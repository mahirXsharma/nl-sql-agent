import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/app/lib/prisma";
import { validateSql } from "@/app/lib/sqlGuard";

type ExplainRow = {
  "QUERY PLAN": { Plan: PlanNode }[];
};

type PlanNode = {
  "Total Cost": number;
  "Plan Rows": number;
  "Node Type": string;
  Plans?: PlanNode[];
}

const COST_THRESHOLD = Number(process.env.COST_THRESHOLD ?? 15);
if (!Number.isFinite(COST_THRESHOLD) || COST_THRESHOLD <= 0) {
  throw new Error("COST_THRESHOLD must be a positive finite number");
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });


export async function POST(req: Request) {
  let sql = "";
  try {

    const { question, approvedSql } = await req.json();
    const isApproved = typeof approvedSql === "string" && approvedSql.trim().length > 0;

    // 1. Live schema introspection from Postgres && only allowing public tables for querying
    const cols = await prisma.$queryRawUnsafe<
      { table_name: string; column_name: string; data_type: string }[]
    >(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name NOT IN ('_prisma_migrations', 'Chat')
      ORDER BY table_name, ordinal_position;
    `);

    const allowedTables = new Set(cols.map((c) => c.table_name));

    if (isApproved) {
      sql = approvedSql.trim().replace(/;+$/, "");
    }
    else {

      if (!question || typeof question !== "string") {
        return NextResponse.json({ error: "Question is required." }, { status: 400 });
      }

      const schemaText = cols
        .map((c) => `"${c.table_name}"."${c.column_name}" (${c.data_type})`)
        .join("\n");

      // 2. Ask Gemini to write Postgres SQL
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-lite",
        contents: `You are a PostgreSQL expert. Given this exact database schema:\n${schemaText}\n\nWrite a single read-only PostgreSQL SELECT query to answer: "${question}"\n\nRules:\n- Return ONLY the raw SQL query. No markdown, no backticks, no explanation.\n- Always double-quote PascalCase table names and camelCase column names (e.g. "Painting", "totalAmount", "createdAt").\n- Always add a sensible LIMIT (max 50) if no limit is implied. Use ILIKE instead of = for case-insensitive text filtering.`,
      });

      sql = (response.text ?? "")
        .replace(/```sql|```/gi, "")
        .trim()
        .replace(/;+$/, "");
    }


    // 3. Guardrail v1.0 (AST): parse SQL, enforce single read-only SELECT, block SELECT INTO & nested mutations
    const check = validateSql(sql, allowedTables);

    if (!check.ok) {
      return NextResponse.json(
        { error: `Blocked ${check.reason}`, sql },
        { status: 403 }
      );
    }

    // 4. Run on Postgres & convert BigInt (from COUNT/SUM) so JSON.stringify doesn't blow up
    const { needsApproval, rawRows, cost, estimatedRows, nodeType } = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '3000ms'");

      const explainRes = await tx.$queryRawUnsafe<ExplainRow[]>(`EXPLAIN (FORMAT JSON) ${sql}`);
      const plan = explainRes[0]["QUERY PLAN"][0].Plan;

      const cost = plan["Total Cost"];
      const estimatedRows = plan["Plan Rows"];
      const nodeType = (plan["Node Type"] === "Limit" && plan.Plans?.[0]) ? plan.Plans[0]["Node Type"] : plan["Node Type"];

      if (!isApproved && cost > COST_THRESHOLD) {
        return {
          needsApproval: true, rawRows: [], cost, estimatedRows, nodeType,
        }
      }

      const rawRows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(sql);

      return {
        needsApproval: false, rawRows, cost, estimatedRows, nodeType,
      };
    });

    const rows = JSON.parse(
      JSON.stringify(rawRows, (_, val) => (typeof val === "bigint" ? Number(val) : val))
    );


    return NextResponse.json({ needsApproval, sql, rows, cost, estimatedRows, nodeType });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Something went wrong";
    return NextResponse.json({ error: message, sql }, { status: 500 });
  }
}
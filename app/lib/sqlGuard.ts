import { Parser } from "node-sql-parser";


const parser = new Parser();
type SelectWithInto = {
    into?: {
        position?: unknown;
    };
};

const FORBIDDEN_TYPES = new Set([
    "drop", "delete", "update", "insert", "alter", "truncate", "create", "grant", "revoke",
]);
// dfs functino to traverse AST
function dfs(root: unknown): boolean {

    if (root === null || typeof root !== "object") return true;

    if ("type" in root && (typeof root.type === "string" && FORBIDDEN_TYPES.has(root.type.toLowerCase()))) return false;

    for (const child of Object.values(root)) {
        if (!dfs(child)) return false;
    }
    return true;
}
export function validateSql(sql: string, allowedTables: Set<string>): { ok: true } | { ok: false; reason: string } {

    try {
        // a. extract the ast
        const out = parser.astify(sql, { database: "PostgresQL" });

        // b. arrafy the ast (if already not)
        const ast = Array.isArray(out) ? out : [out];
        if (ast.length !== 1) throw new Error("Multiple SQL statements are not allowed");

        // c. reject if the type is NOT select + also reject if it contians INTO
        const stmt = ast[0];
        if (stmt.type !== "select") throw new Error("Only SELECT statements are allowed");

        // into is not in present in interface Select, so we gotta extract it ourselves
        const into = (stmt as SelectWithInto).into;
        if (into?.position) throw new Error("SELECT INTO is not allowed");

        // d. walking the ast recursively to reject any nested node with type other than select
        const isSafe = dfs(ast);
        if (!isSafe) throw new Error("Malicious Query");

        // extracting cte names -> coz these are allowed to be query
        const cteNames = new Set((stmt.with ?? []).map((w) => w.name.value))
        
        // e. reject if the user tries to query a table which is not public
        const tables = parser.tableList(sql, { database: "PostgresQL" });
        for (const entry of tables) {
            const [, schema, table] = entry.split("::");
            if (schema === "null" && cteNames.has(table)) continue;

            if (schema !== "null" && schema !== "public") {
                throw new Error(`Access to schema "${schema}" is not allowed`);
            }

            if (allowedTables && !allowedTables.has(table)) {
                throw new Error(`Access to table "${table}" is not allowed`);
            }
        }

        return { ok: true };

    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : "Something went wrong";
        return { ok: false, reason: msg }
    }
}


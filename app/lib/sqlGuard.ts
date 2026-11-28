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
export function validateSql(sql: string): { ok: true } | { ok: false; reason: string } {
    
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

        return { ok: true };

    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : "Something went wrong";
        return { ok: false, reason: msg }
    }
}


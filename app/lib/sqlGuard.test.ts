import { describe, it, expect } from "vitest";
import { validateSql } from "./sqlGuard";

describe("validateSql", () => {
      it("allows a normal SELECT query", () => {
        const result = validateSql('SELECT * FROM "Painting"');
        expect(result.ok).toBe(true);
      });

      it("blocks DROP/DELTE/ etc that are NOT SELECT and can harm/mutate DB", ()=>{
        const result = validateSql(`DROP TABLE "Painting"`);
        expect(result.ok).toBe(false);
      })
      it("allows if 'drop' is present as a string not a keyword", ()=>{
        const result = validateSql(`SELECT * FROM "Painting" WHERE "title" = 'Rain Drop'`);
        expect(result.ok).toBe(true);
      })

    it("reject any query that tries to perform any operation except SELECT", () => {
        const result = validateSql(`SELECT * INTO backup FROM "Painting"`);
        expect(result.ok).toBe(false);
    })

    it("if a multistatement query has anything except SELECT anywhere, then reject it", ()=>{
        const result = validateSql(`SELECT 1; DELETE FROM "Painting"`);
        expect(result.ok).toBe(false);
    })

    it("block deep rooted delete statements/ tricky edge cases ", ()=>{
        const result = validateSql(`WITH d AS (DELETE FROM "Painting" RETURNING *) SELECT * FROM d`);
        expect(result.ok).toBe(false);
    })

    it("blocks any garbage input query", ()=>{
        const result = validateSql(`SELECT FROM WHERE`);
        expect(result.ok).toBe(false);
    })

});
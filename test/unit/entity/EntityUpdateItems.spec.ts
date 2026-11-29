import { describe, expect, it, vi } from "vitest"

import { createMockSupabaseClient } from "../../helpers/mock-client"

import { Entity } from "@/entity"
import { PartitionedEntity } from "@/entity/PartitionedEntity"
import type { SupabaseClientType } from "@/types"

type MockBuilder = Record<
  "update" | "upsert" | "insert" | "match" | "in" | "is" | "select" | "single",
  ReturnType<typeof vi.fn>
>

/**
 * Grabs the query builder that the mock client's `from()` produced for the
 * most recent call, so we can assert which PostgREST methods were invoked.
 */
const lastBuilder = (client: SupabaseClientType): MockBuilder => {
  const fromMock = client.from as unknown as ReturnType<typeof vi.fn>
  const result = fromMock.mock.results.at(-1)
  if (!result) throw new Error("from() was never called")
  return result.value as MockBuilder
}

const rows = [
  { id: "1", user_id: "u1", name: "alpha", signed_out: "2026-11-29T00:00:00Z" },
  { id: "2", user_id: "u1", name: "beta", signed_out: "2026-11-29T00:00:00Z" },
]

describe("updateItems runs an UPDATE, never an UPSERT", () => {
  describe("Entity", () => {
    it("calls update(data) filtered by where, wherein and is, and returns the updated rows", async () => {
      const client = createMockSupabaseClient({ data: rows })
      const Agents = Entity(client, "agents", { softDelete: false })
      const data = { signed_out: "2026-11-29T00:00:00Z" }

      const result = await Agents.updateItems({
        where: { user_id: "u1" },
        data,
        wherein: { name: ["alpha", "beta"] },
        is: { deleted: null },
      }).manyOrThrow()

      const builder = lastBuilder(client)
      expect(client.from).toHaveBeenCalledWith("agents")
      expect(builder.update).toHaveBeenCalledTimes(1)
      expect(builder.update).toHaveBeenCalledWith(data)
      expect(builder.upsert).not.toHaveBeenCalled()
      expect(builder.insert).not.toHaveBeenCalled()
      expect(builder.match).toHaveBeenCalledWith({ user_id: "u1" })
      expect(builder.in).toHaveBeenCalledWith("name", ["alpha", "beta"])
      expect(builder.is).toHaveBeenCalledWith("deleted", null)
      expect(builder.select).toHaveBeenCalled()
      expect(builder.single).not.toHaveBeenCalled()
      expect(result.toArray()).toEqual(rows)
    })

    it("returns an empty list when nothing matches", async () => {
      const client = createMockSupabaseClient({ data: [] })
      const Agents = Entity(client, "agents", { softDelete: false })

      const result = await Agents.updateItems({ where: { user_id: "nobody" }, data: { name: "x" } }).manyOrThrow()

      expect(lastBuilder(client).update).toHaveBeenCalledWith({ name: "x" })
      expect(lastBuilder(client).upsert).not.toHaveBeenCalled()
      expect(result.toArray()).toEqual([])
    })

    it("surfaces a database error", async () => {
      const client = createMockSupabaseClient({ data: null, error: { message: "update failed" } })
      const Agents = Entity(client, "agents", { softDelete: false })

      await expect(Agents.updateItems({ where: { user_id: "u1" }, data: { name: "x" } }).manyOrThrow()).rejects.toThrow(
        "update failed",
      )
    })

    it("uses the configured schema", async () => {
      const client = createMockSupabaseClient({ data: rows })
      const Agents = Entity(client, "agents", { softDelete: false, schema: "agent_gate" })

      await Agents.updateItems({ where: { user_id: "u1" }, data: { name: "x" } }).manyOrThrow()

      const schemaMock = client.schema as unknown as ReturnType<typeof vi.fn>
      expect(schemaMock).toHaveBeenCalledWith("agent_gate")
      const schemaFrom = (schemaMock.mock.results.at(-1)?.value as { from: ReturnType<typeof vi.fn> }).from
      const builder = schemaFrom.mock.results.at(-1)?.value as MockBuilder
      expect(builder.update).toHaveBeenCalledWith({ name: "x" })
      expect(builder.upsert).not.toHaveBeenCalled()
    })
  })

  describe("PartitionedEntity", () => {
    it("calls update(data) filtered by the partition key and where, and returns the updated rows", async () => {
      const client = createMockSupabaseClient({ data: rows })
      const Agents = PartitionedEntity<"agents", string>(client, "agents", {
        partitionField: "user_id",
        softDelete: false,
      })
      const data = { signed_out: "2026-11-29T00:00:00Z" }

      const result = await Agents.updateItems("u1", {
        where: { name: "alpha" },
        data,
        wherein: { id: ["1", "2"] },
        is: { deleted: null },
      }).manyOrThrow()

      const builder = lastBuilder(client)
      expect(builder.update).toHaveBeenCalledTimes(1)
      expect(builder.update).toHaveBeenCalledWith(data)
      expect(builder.upsert).not.toHaveBeenCalled()
      expect(builder.insert).not.toHaveBeenCalled()
      expect(builder.match).toHaveBeenCalledWith({ user_id: "u1", name: "alpha" })
      expect(builder.in).toHaveBeenCalledWith("id", ["1", "2"])
      expect(builder.is).toHaveBeenCalledWith("deleted", null)
      expect(builder.single).not.toHaveBeenCalled()
      expect(result.toArray()).toEqual(rows)
    })
  })
})

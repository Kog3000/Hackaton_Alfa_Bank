import assert from "node:assert/strict";
import test from "node:test";
import { readJsonFile } from "../src/api.ts";

const read = bytes => readJsonFile(new File([bytes], "process.json"));

test("accepts UTF-8 BOM, nested objects and repeated names across objects", async () => {
  const value = { names: [{ "имя": '{ "x": 1 }' }, { "имя": "✓" }] };
  assert.deepEqual(await read("\uFEFF" + JSON.stringify(value)), value);
});

test("rejects malformed UTF-8 even inside a quoted value", async () => {
  await assert.rejects(read(new Uint8Array([34, 255, 34])), /UTF-8/);
});

test("rejects repeated keys including escaped spellings", async () => {
  await assert.rejects(read(String.raw`{"values":[{"name":1,"\u006eame":2}]}`), /name.*повторяется/);
});

import { expect, test } from "bun:test";
import { HurlParser } from "../src/app/Editor/HurlParser";

test("highlights with the grammar's highlight queries", async () => {
  const source = "# login\nPOST https://{{host}}/api\nAuthorization: Bearer {{token}}\nHTTP 200\n[Asserts]\njsonpath \"$.ok\" == true\nheader \"X\" contains \"y\"\n";
  const parser = new HurlParser();
  const spans = (await parser.highlight(source))!.map(({ from, to, name }) => `${name} ${source.slice(from, to)}`);
  for (const span of ["comment # login", "type.builtin POST", "variable host", "property Authorization", "number 200", "property [Asserts]", "function.builtin jsonpath", "string \"$.ok\"", "operator ==", "boolean true", "keyword.operator contains"])
    expect(spans).toContain(span);
  parser.stop();
});

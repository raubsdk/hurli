import { describe, expect, test } from "bun:test";
import { prettifyBody } from "../src/app/Editor/bodyFormatting";

describe("request body prettification", () => {
  test("JSON preserves large numbers, duplicate keys and Hurl templates", async () => {
    const source = '{"id":9007199254740993,"id":{{id}},"name":"{{name}}","values":[]}';
    expect(await prettifyBody(source, "json")).toBe('{\n  "id": 9007199254740993,\n  "id": {{id}},\n  "name": "{{name}}",\n  "values": []\n}');
  });

  test("JSON preserves escaped strings and placeholder-like values", async () => {
    const source = '{"value":"98765432119 \\"quote\\" {{name}}"}';
    expect(await prettifyBody(source, "json")).toBe('{\n  "value": "98765432119 \\"quote\\" {{name}}"\n}');
  });

  test("invalid JSON and GraphQL reject without returning a replacement", async () => {
    await expect(prettifyBody('{"name":', "json")).rejects.toThrow();
    await expect(prettifyBody('query { user(', "graphql")).rejects.toThrow();
  });

  test("GraphQL formats selections and preserves templates", async () => {
    expect(await prettifyBody('query { user(id: {{id}}) { name email } }', "graphql")).toBe('query {\n  user(id: {{id}}) {\n    name\n    email\n  }\n}');
  });

  test("GraphQL formats Hurl variables separately as JSON", async () => {
    expect(await prettifyBody('query($id: ID!) { user(id: $id) { name } }\nvariables {"id":{{id}}}', "graphql"))
      .toBe('query ($id: ID!) {\n  user(id: $id) {\n    name\n  }\n}\nvariables {\n  "id": {{id}}\n}');
  });

  test("variables inside a GraphQL block string are not a Hurl variables block", async () => {
    const source = 'query { search(text: """\nvariables are text\n""") }';
    expect(await prettifyBody(source, "graphql")).toContain("variables are text");
  });

  test("text detects JSON, including templates", async () => {
    expect(await prettifyBody('{"id":{{id}}}', "text")).toBe('{\n  "id": {{id}}\n}');
  });

  test("plain text trims trailing spaces and normalizes line breaks without changing indentation", async () => {
    expect(await prettifyBody('  hello  \r\n{{name}}\t\rbye  \n', "text")).toBe('  hello\n{{name}}\nbye\n');
    expect(await prettifyBody(' \r\n\t\r', "text")).toBe('\n\n');
    expect(await prettifyBody('', "text")).toBe('');
  });
});

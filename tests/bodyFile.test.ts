import { expect, test } from "bun:test";
import { bodyFileName } from "../src/app/Execution/bodyFile";

test("Save body names the file after the URL, adding the type's extension and, as received, the encoding's", () => {
  expect(bodyFileName("https://a.example/v1/users", "application/json; charset=utf-8")).toBe("users.json");
  expect(bodyFileName("https://a.example/report.csv?x=1", "text/csv")).toBe("report.csv");
  expect(bodyFileName("https://a.example/", "Text/HTML")).toBe("response.html");
  expect(bodyFileName("not a url", "application/octet-stream")).toBe("response");
  expect(bodyFileName("https://a.example/brotli", "application/json", "br")).toBe("brotli.json.br");
  expect(bodyFileName("https://a.example/data", "application/json", "gzip, br")).toBe("data.json.br");
  expect(bodyFileName("https://a.example/data", "application/json", "compress")).toBe("data.json");
});

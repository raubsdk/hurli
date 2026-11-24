import { StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";

/** `key=value` lines and `#` comments, as Hurl's variable files read them. Colours come from tok-* classes in App.css. */
const envLanguage = StreamLanguage.define<null>({
  startState: () => null,
  token(stream) {
    if (stream.sol()) {
      if (stream.match(/^\s*#.*/)) return "comment";
      if (stream.match(/^[^=]+(?==)/)) return "propertyName";
    }
    if (stream.eat("=")) return "operator";
    stream.skipToEnd();
    return "string";
  },
  languageData: { commentTokens: { line: "#" } },
});

export const envSyntax = [envLanguage, syntaxHighlighting(classHighlighter)];

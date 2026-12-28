import type * as Monaco from "monaco-editor";

let registered = false;

export function registerRobinPathLanguage(monaco: typeof Monaco) {
  if (registered) return;
  registered = true;

  monaco.languages.register({
    id: "robinpath",
    extensions: [".rp"],
    aliases: ["RobinPath", "robinpath"],
  });

  // ── Monarch Tokenizer ───────────────────────────────────────

  monaco.languages.setMonarchTokensProvider("robinpath", {
    defaultToken: "",
    ignoreCase: false,

    // Block-start keywords
    blockStart: [
      "if", "for", "def", "define", "do", "with", "on",
      "together", "think", "scope",
    ],
    // Block-end keywords
    blockEnd: [
      "endif", "endfor", "enddef", "enddo", "endwith", "endon",
      "endtogether", "endthink", "endscope",
    ],
    // Mid-block
    midBlock: ["else", "elseif", "then"],
    // Control flow
    controlFlow: [
      "return", "break", "continue", "into", "in",
      "from", "to", "by", "step", "key", "use", "catch",
    ],
    // Declaration
    declaration: ["var", "const", "set", "empty"],
    // Think block options
    thinkOptions: ["stream", "guard", "fallback", "observe", "memory", "tools", "as"],
    // Logical
    logical: ["and", "or", "not"],
    // Modifiers
    modifiers: ["iftrue", "iffalse"],
    // Literals
    literals: ["true", "false", "null"],
    // Built-in global functions
    builtins: [
      "log", "say", "print", "range", "repeat", "tag", "meta", "setMeta",
      "getMeta", "getType", "has", "clear", "forget", "get", "progress",
      "explain", "trigger", "silent", "obj", "array",
    ],

    operators: [
      "==", "!=", ">=", "<=", "=>", ">", "<", "=",
      "+", "-", "*", "/", "%", "&&", "||", "!",
    ],

    tokenizer: {
      root: [
        // Decorators
        [/@(?:retry|timeout|budget|desc|description|title|param|arg|required)\b/, "annotation"],

        // Comments
        [/#.*$/, "comment"],

        // Strings
        [/"/, "string", "@string_double"],
        [/'/, "string", "@string_single"],
        [/`/, "string", "@string_template"],

        // Numbers
        [/\b\d+(?:\.\d+)?\b/, "number"],

        // Variables with dot path: $obj.nested.path
        [/\$[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*/, "variable"],
        // Bare $ (last value)
        [/\$/, "variable"],

        // Module.function pattern: word.word
        [/([a-zA-Z_]\w*)(\.)([a-zA-Z_]\w*)/, ["type.identifier", "delimiter", "function"]],

        // Identifiers & keywords
        [/[a-zA-Z_]\w*/, {
          cases: {
            "@blockStart": "keyword",
            "@blockEnd": "keyword",
            "@midBlock": "keyword",
            "@controlFlow": "keyword",
            "@declaration": "keyword",
            "@thinkOptions": "keyword",
            "@logical": "keyword.operator",
            "@modifiers": "keyword.operator",
            "@literals": "constant.language",
            "@builtins": "function",
            "@default": "identifier",
          },
        }],

        // Operators
        [/[=><!]=?|&&|\|\||[+\-*/%!]/, "operator"],

        // Brackets
        [/[[\](){}]/, "delimiter.bracket"],

        // Whitespace
        [/\s+/, "white"],
      ],

      // String with variable interpolation
      string_double: [
        [/\$[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*/, "variable"],
        [/\\./, "string.escape"],
        [/[^"\\$]+/, "string"],
        [/"/, "string", "@pop"],
      ],
      string_single: [
        [/\\./, "string.escape"],
        [/[^'\\]+/, "string"],
        [/'/, "string", "@pop"],
      ],
      string_template: [
        [/\$[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*/, "variable"],
        [/\\./, "string.escape"],
        [/[^`\\$]+/, "string"],
        [/`/, "string", "@pop"],
      ],
    },
  } as Monaco.languages.IMonarchLanguage);

  // ── Auto-closing pairs & brackets ──────────────────────────

  monaco.languages.setLanguageConfiguration("robinpath", {
    comments: {
      lineComment: "#",
    },
    brackets: [
      ["[", "]"],
      ["(", ")"],
      ["{", "}"],
    ],
    autoClosingPairs: [
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "`", close: "`" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "{", close: "}" },
    ],
    surroundingPairs: [
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: "`", close: "`" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "{", close: "}" },
    ],
    // Auto-indent: indent after block-start, outdent on block-end
    indentationRules: {
      increaseIndentPattern: /^\s*(if|for|def|define|do|with|on|together|think|scope|else|elseif)\b/,
      decreaseIndentPattern: /^\s*(endif|endfor|enddef|enddo|endwith|endon|endtogether|endthink|endscope|else|elseif)\b/,
    },
    // Block folding markers
    folding: {
      markers: {
        start: /^\s*(if|for|def|define|do|with|on|together|think|scope)\b/,
        end: /^\s*(endif|endfor|enddef|enddo|endwith|endon|endtogether|endthink|endscope)\b/,
      },
    },
    // Word pattern for autocomplete and double-click selection
    wordPattern: /(-?\d*\.\d\w*)|(\$?[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*)/,
    // Enter rules: indent after block-start keywords, outdent on block-end
    onEnterRules: [
      // After block-start keywords → indent next line
      {
        beforeText: /^\s*(if\b.*then|for\b.*\bin\b|def\b|define\b|do\b|with\b|on\b|together\b|think\b|scope\b).*$/,
        action: { indentAction: monaco.languages.IndentAction.Indent },
      },
      // After else/elseif → indent next line
      {
        beforeText: /^\s*(else|elseif)\b.*$/,
        action: { indentAction: monaco.languages.IndentAction.Indent },
      },
    ],
  });

  // ── Autocomplete ───────────────────────────────────────────

  monaco.languages.registerCompletionItemProvider("robinpath", {
    triggerCharacters: [".", "$", "@"],
    provideCompletionItems: (model, position) => {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      // Check if we're after a dot (module.function completion)
      const lineContent = model.getLineContent(position.lineNumber);
      const textBeforeCursor = lineContent.substring(0, position.column - 1);
      const dotMatch = textBeforeCursor.match(/(\w+)\.\s*$/);

      const suggestions: Monaco.languages.CompletionItem[] = [];

      if (dotMatch) {
        const moduleName = dotMatch[1];
        const moduleFunctions = _dynamicModuleFunctions[moduleName];
        if (moduleFunctions) {
          for (const fn of moduleFunctions) {
            suggestions.push({
              label: fn,
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: fn,
              range,
              detail: moduleName,
            });
          }
        }
        return { suggestions };
      }

      // Block snippet completions — insert full block structure with cursor placement
      const blockSnippets: { label: string; insert: string; detail: string }[] = [
        { label: "if", insert: "if ${1:condition} then\n\t${0}\nendif", detail: "if...then...endif block" },
        { label: "for", insert: "for ${1:\\$item} in ${2:collection}\n\t${0}\nendfor", detail: "for...in...endfor loop" },
        { label: "for range", insert: "for ${1:\\$i} from ${2:1} to ${3:10}\n\t${0}\nendfor", detail: "for...from...to loop" },
        { label: "def", insert: "def ${1:name}\n\t${0}\nenddef", detail: "function definition" },
        { label: "do", insert: "do\n\t${0}\nenddo", detail: "do...enddo block" },
        { label: "think", insert: "think ${1:\"prompt\"}\n\t${0}\nendthink", detail: "AI think block" },
        { label: "on", insert: "on ${1:event}\n\t${0}\nendon", detail: "event handler" },
        { label: "together", insert: "together\n\t${0}\nendtogether", detail: "parallel execution" },
        { label: "with", insert: "with ${1:module}\n\t${0}\nendwith", detail: "with...endwith scope" },
        { label: "scope", insert: "scope\n\t${0}\nendscope", detail: "variable scope" },
      ];

      for (const snip of blockSnippets) {
        suggestions.push({
          label: snip.label,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: snip.insert,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
          detail: snip.detail,
          sortText: "0" + snip.label,
        });
      }

      // Plain keywords (non-block)
      const keywords = [
        "then", "else", "elseif",
        "endif", "endfor", "enddef", "enddo", "endwith", "endon",
        "endtogether", "endthink", "endscope",
        "into", "as", "in", "stream", "guard", "fallback", "observe", "memory", "tools",
        "return", "break", "continue", "use", "catch",
        "var", "const", "set", "empty",
        "from", "to", "by", "step", "key",
        "and", "or", "not", "iftrue", "iffalse",
        "true", "false", "null",
      ];

      for (const kw of keywords) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          range,
        });
      }

      // Built-in functions
      const builtins = [
        "log", "say", "print", "range", "repeat", "tag", "meta", "setMeta",
        "getMeta", "getType", "has", "clear", "forget", "get", "progress",
        "explain", "trigger", "silent", "obj", "array",
      ];

      for (const fn of builtins) {
        suggestions.push({
          label: fn,
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: fn,
          range,
        });
      }

      // Decorators
      const decorators = [
        "@retry", "@timeout", "@budget", "@desc", "@description",
        "@title", "@param", "@arg", "@required",
      ];

      for (const dec of decorators) {
        suggestions.push({
          label: dec,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: dec + " ",
          range,
        });
      }

      // Module names
      for (const mod of _dynamicModuleNames) {
        suggestions.push({
          label: mod,
          kind: monaco.languages.CompletionItemKind.Module,
          insertText: mod + ".",
          range,
        });
      }

      // $variables from current file
      const fullText = model.getValue();
      const varRegex = /\$([a-zA-Z_]\w*)/g;
      const seen = new Set<string>();
      let match;
      while ((match = varRegex.exec(fullText)) !== null) {
        if (!seen.has(match[1])) {
          seen.add(match[1]);
          suggestions.push({
            label: "$" + match[1],
            kind: monaco.languages.CompletionItemKind.Variable,
            insertText: "$" + match[1],
            range,
          });
        }
      }

      // Block-end suggestions based on current context
      const currentLine = model.getLineContent(position.lineNumber).trim();
      const blockPairs: Record<string, string> = {
        think: "endthink", do: "enddo", if: "endif", for: "endfor",
        def: "enddef", define: "enddef", on: "endon",
        together: "endtogether", with: "endwith", scope: "endscope",
      };
      const firstWord = currentLine.split(/[\s"'(]/)[0];
      if (blockPairs[firstWord]) {
        suggestions.push({
          label: blockPairs[firstWord],
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: blockPairs[firstWord],
          range,
          sortText: "0",
          detail: "close block",
        });
      }

      return { suggestions };
    },
  });

  // ── Hover Provider ─────────────────────────────────────────

  monaco.languages.registerHoverProvider("robinpath", {
    provideHover: (model, position) => {
      const word = model.getWordAtPosition(position);
      if (!word) return null;

      const lineContent = model.getLineContent(position.lineNumber);
      const textBefore = lineContent.substring(0, word.startColumn - 1);
      const textAfter = lineContent.substring(word.endColumn - 1);

      // Check for module.function pattern
      const dotBefore = textBefore.match(/(\w+)\.$/);
      const dotAfter = textAfter.match(/^\.(\w+)/);

      let hoverText: string | null = null;

      if (dotBefore) {
        const moduleName = dotBefore[1];
        const funcName = word.word;
        const desc = _dynamicFunctionDescriptions[`${moduleName}.${funcName}`];
        if (desc) hoverText = `**${moduleName}.${funcName}**\n\n${desc}`;
      } else if (dotAfter) {
        const moduleName = word.word;
        const funcName = dotAfter[1];
        const desc = _dynamicFunctionDescriptions[`${moduleName}.${funcName}`];
        if (desc) hoverText = `**${moduleName}.${funcName}**\n\n${desc}`;
      } else {
        const desc = _dynamicFunctionDescriptions[word.word];
        if (desc) hoverText = `**${word.word}**\n\n${desc}`;
      }

      if (hoverText) {
        return {
          range: new monaco.Range(
            position.lineNumber, word.startColumn,
            position.lineNumber, word.endColumn
          ),
          contents: [{ value: hoverText }],
        };
      }
      return null;
    },
  });
}

// ── Dynamic module data (populated by updateCompletions) ──────

let _dynamicModuleNames: string[] = [];
let _dynamicModuleFunctions: Record<string, string[]> = {};
let _dynamicFunctionDescriptions: Record<string, string> = {};

/**
 * Update the editor's autocomplete and hover data from installed modules.
 * Call this after loading modules from the CLI.
 */
export function updateRobinPathCompletions(
  modules: Array<{
    shortName: string;
    functions: string[];
    functionMetadata?: Record<string, { description?: string }>;
  }>
) {
  _dynamicModuleNames = modules.map((m) => m.shortName);
  _dynamicModuleFunctions = {};
  _dynamicFunctionDescriptions = {};

  for (const mod of modules) {
    _dynamicModuleFunctions[mod.shortName] = mod.functions;

    if (mod.functionMetadata) {
      for (const [funcName, meta] of Object.entries(mod.functionMetadata)) {
        if (meta.description) {
          _dynamicFunctionDescriptions[`${mod.shortName}.${funcName}`] = meta.description;
        }
      }
    }
  }
}

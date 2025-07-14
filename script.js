// ------------- Tokenizer ----------------
const KEYWORDS = new Set(["int", "if", "else", "return"]);
const token_spec = [
  ["NUMBER", /\b\d+\b/g],
  ["ID", /\b[A-Za-z_][A-Za-z0-9_]*\b/g],
  ["SYMBOL", /[{}();>=,]/g],
  ["OP", /[+\-*/%]/g],
];

function tokenize(code) {
  const tokens = [];
  let pos = 0;

  while (pos < code.length) {
    let match = null;
    for (let [type, regex] of token_spec) {
      regex.lastIndex = pos;
      match = regex.exec(code);
      if (match && match.index === pos) {
        const value = match[0];
        if (type === "ID" && KEYWORDS.has(value)) {
          tokens.push(["KEYWORD", value]);
        } else {
          tokens.push([type, value]);
        }
        pos += value.length;
        break;
      }
    }

    if (!match) {
      if (/\s/.test(code[pos])) {
        pos += 1;
      } else {
        throw new Error("Unexpected character: " + code[pos]);
      }
    }
  }

  return tokens;
}

// ------------- AST Parsing ----------------
function parseAST(tokens) {
  let i = 0;
  const symbolTable = {};
  const errors = [];

  function expect(type, value = null) {
    if (i >= tokens.length) throw new Error("Unexpected end of input");
    const [tType, tVal] = tokens[i];
    if (tType !== type || (value !== null && tVal !== value)) {
      throw new Error(`Expected ${type} ${value}, got ${tType} ${tVal}`);
    }
    i++;
    return tVal;
  }

  function parseFunction() {
    expect("KEYWORD", "int");
    const name = expect("ID");
    expect("SYMBOL", "(");
    const params = [];
    if (tokens[i][1] !== ")") {
      while (true) {
        expect("KEYWORD", "int");
        const paramName = expect("ID");
        params.push(paramName);
        symbolTable[paramName] = "int";
        if (tokens[i][1] === ")") break;
        expect("SYMBOL", ",");
      }
    }
    expect("SYMBOL", ")");
    expect("SYMBOL", "{");

    const body = [];
    while (i < tokens.length && tokens[i][1] !== "}") {
      body.push(parseStatement());
    }

    expect("SYMBOL", "}");
    return {
      type: "Function",
      name,
      params,
      body,
    };
  }

  function parseStatement() {
    if (tokens[i][1] === "int") return parseDeclaration();
    if (tokens[i][1] === "return") return parseReturn();
    if (tokens[i][1] === "if") return parseIf();
    throw new Error(`Unknown statement: ${tokens[i]}`);
  }

  function parseDeclaration() {
    expect("KEYWORD", "int");
    const varName = expect("ID");
    expect("SYMBOL", "=");
    const expr = parseExpression();
    expect("SYMBOL", ";");
    if (symbolTable[varName]) {
      errors.push(`Variable '${varName}' already declared.`);
    }
    symbolTable[varName] = "int";
    return { type: "Declare", name: varName, expr };
  }

  function parseReturn() {
    expect("KEYWORD", "return");
    const expr = parseExpression();
    expect("SYMBOL", ";");
    return { type: "Return", expr };
  }

  function parseIf() {
    expect("KEYWORD", "if");
    expect("SYMBOL", "(");
    const condition = parseExpression();
    expect("SYMBOL", ")");
    expect("SYMBOL", "{");

    const thenBranch = [];
    while (tokens[i][1] !== "}") {
      thenBranch.push(parseStatement());
    }
    expect("SYMBOL", "}");

    let elseBranch = [];
    if (tokens[i] && tokens[i][1] === "else") {
      expect("KEYWORD", "else");
      expect("SYMBOL", "{");
      while (tokens[i][1] !== "}") {
        elseBranch.push(parseStatement());
      }
      expect("SYMBOL", "}");
    }

    return { type: "If", condition, thenBranch, elseBranch };
  }

  function parseExpression() {
    let left = parsePrimary();
    while (i < tokens.length && tokens[i][0] === "OP") {
      const op = tokens[i][1];
      i++;
      const right = parsePrimary();
      left = { type: "BinOp", op, left, right };
    }
    return left;
  }

  function parsePrimary() {
    const token = tokens[i];
    if (token[0] === "NUMBER") {
      i++;
      return { type: "Number", value: token[1] };
    } else if (token[0] === "ID") {
      i++;
      const varName = token[1];
      if (!symbolTable[varName]) {
        errors.push(`Undeclared variable: ${varName}`);
      }
      return { type: "Var", name: varName };
    } else if (token[1] === "(") {
      i++;
      const expr = parseExpression();
      expect("SYMBOL", ")");
      return expr;
    }
    throw new Error(`Invalid expression near ${token}`);
  }

  const ast = parseFunction();
  return { ast, symbolTable, errors };
}

// ------------- TAC Generation ----------------
function generateTAC(node) {
  const code = [];
  let tempId = 0;
  function newTemp() {
    return `t${tempId++}`;
  }

  function visit(n) {
    if (!n) return;
    switch (n.type) {
      case "Declare":
        const right = visit(n.expr);
        code.push(`${n.name} = ${right}`);
        break;
      case "Return":
        const val = visit(n.expr);
        code.push(`return ${val}`);
        break;
      case "Number":
        return n.value;
      case "Var":
        return n.name;
      case "BinOp":
        const left = visit(n.left);
        const rightOp = visit(n.right);
        const temp = newTemp();
        code.push(`${temp} = ${left} ${n.op} ${rightOp}`);
        return temp;
      case "If":
        const cond = visit(n.condition);
        const labelTrue = `L${tempId++}`;
        const labelEnd = `L${tempId++}`;
        code.push(`if ${cond} goto ${labelTrue}`);
        if (n.elseBranch.length) {
          n.elseBranch.forEach(stmt => visit(stmt));
        }
        code.push(`goto ${labelEnd}`);
        code.push(`${labelTrue}:`);
        n.thenBranch.forEach(stmt => visit(stmt));
        code.push(`${labelEnd}:`);
        break;
    }
  }

  if (node.body) {
    node.body.forEach(stmt => visit(stmt));
  }

  return code;
}

// ------------- AST Renderer ----------------
function renderAST(node) {
  function createNode(obj) {
    const li = document.createElement("li");
    if (typeof obj === "string" || typeof obj === "number") {
      li.textContent = obj;
      return li;
    }

    li.textContent = obj.type || "Node";
    li.classList.add("collapsed");

    if (obj.name) li.textContent += ` (${obj.name})`;
    if (obj.value) li.textContent += ` = ${obj.value}`;
    if (obj.op) li.textContent += ` [${obj.op}]`;

    const children = [];
    for (const key in obj) {
      if (["type", "name", "value", "op"].includes(key)) continue;
      const child = obj[key];
      if (Array.isArray(child)) {
        child.forEach(sub => {
          children.push(createNode(sub));
        });
      } else if (typeof child === "object" && child !== null) {
        children.push(createNode(child));
      }
    }

    if (children.length) {
      const ul = document.createElement("ul");
      children.forEach(c => ul.appendChild(c));
      li.appendChild(ul);

      li.onclick = e => {
        e.stopPropagation();
        li.classList.toggle("expanded");
      };
    }

    return li;
  }

  const root = document.createElement("ul");
  root.appendChild(createNode(node));
  return root;
}

// ------------- Main Driver ----------------
function analyzeCode() {
  try {
    const code = document.getElementById("codeInput").value;
    const tokens = tokenize(code);
    const { ast, symbolTable, errors } = parseAST(tokens);
    const tac = generateTAC(ast);

    document.getElementById("tokens").textContent = tokens.map(t => t.join(" ")).join("\n");

    const viewer = document.getElementById("astViewer");
    viewer.innerHTML = "";
    viewer.appendChild(renderAST(ast));

    document.getElementById("symbolTable").textContent =
      Object.entries(symbolTable).map(([k, v]) => `${k}: ${v}`).join("\n") || "None";

    document.getElementById("semanticErrors").textContent = errors.length
      ? errors.join("\n")
      : "No semantic errors found.";

    document.getElementById("tac").textContent = tac.join("\n");
  } catch (e) {
    alert("Error: " + e.message);
  }
}

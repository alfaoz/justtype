// The palette's `=`: sums worked out as you type, and math written for you
// with a picture of how it will look (KaTeX, in the rich editor's `$...$`).

// Arithmetic, read by hand (never eval): + - * / ^ %, brackets, a few
// functions and constants. Null when it is not a sum.
const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const CONSTS = { pi: Math.PI, π: Math.PI, e: Math.E };

export function evaluate(input) {
  const src = (input || '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.').trim();
  if (!src || !/\d|pi|π/.test(src) || /\\/.test(src)) return null;
  let i = 0;
  const peek = () => { while (src[i] === ' ') i++; return src[i]; };
  const expr = () => {
    let v = term();
    for (let c = peek(); c === '+' || c === '-'; c = peek()) { i++; v = c === '+' ? v + term() : v - term(); }
    return v;
  };
  const term = () => {
    let v = unary();
    for (let c = peek(); c === '*' || c === '/' || c === '%'; c = peek()) {
      i++;
      const r = unary();
      v = c === '*' ? v * r : c === '/' ? v / r : v % r;
    }
    return v;
  };
  // -2^2 is -4: the sign binds looser than the power
  const unary = () => {
    const c = peek();
    if (c === '-') { i++; return -unary(); }
    if (c === '+') { i++; return unary(); }
    return power();
  };
  const power = () => {
    const base = atom();
    if (peek() === '^') { i++; return base ** unary(); }
    return base;
  };
  const atom = () => {
    const c = peek();
    if (c === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('bracket'); i++; return v; }
    const num = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { i += num[0].length; return parseFloat(num[0]); }
    const word = /^[a-zπ]+/i.exec(src.slice(i));
    if (word) {
      const w = word[0].toLowerCase();
      i += word[0].length;
      if (w in CONSTS) return CONSTS[w];
      if (w in FUNCS && peek() === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('bracket'); i++; return FUNCS[w](v); }
    }
    throw new Error('not a sum');
  };
  try {
    const v = expr();
    if (peek() !== undefined || !Number.isFinite(v)) return null;
    return v;
  } catch {
    return null;
  }
}

export const formatNumber = (v) => {
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toPrecision(12)));
};

// Math to write, each with a word on what it is. Letters stand for what
// to fill in.
export const MATH = [
  { name: 'fraction', words: 'over divide', tex: '\\frac{a}{b}', help: 'a over b' },
  { name: 'square root', words: 'sqrt radical', tex: '\\sqrt{x}', help: 'the root of x' },
  { name: 'nth root', words: 'cube root radical', tex: '\\sqrt[n]{x}', help: 'the nth root of x' },
  { name: 'power', words: 'exponent squared superscript', tex: 'x^{2}', help: 'x to a power' },
  { name: 'subscript', words: 'index lower', tex: 'x_{i}', help: 'x with an index' },
  { name: 'sum', words: 'sigma series', tex: '\\sum_{i=1}^{n} x_i', help: 'add up from i = 1 to n' },
  { name: 'product', words: 'pi multiply series', tex: '\\prod_{i=1}^{n} x_i', help: 'multiply from i = 1 to n' },
  { name: 'integral', words: 'area antiderivative', tex: '\\int_{a}^{b} f(x)\\,dx', help: 'f from a to b' },
  { name: 'limit', words: 'approaches tends', tex: '\\lim_{x \\to 0} f(x)', help: 'f as x goes to 0' },
  { name: 'derivative', words: 'differentiate slope', tex: '\\frac{d}{dx} f(x)', help: 'the rate f changes' },
  { name: 'partial derivative', words: 'partial differentiate', tex: '\\frac{\\partial f}{\\partial x}', help: 'f changing with x alone' },
  { name: 'matrix', words: 'grid array', tex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', help: 'rows split by \\\\, columns by &' },
  { name: 'cases', words: 'piecewise braces', tex: 'f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}', help: 'one value per case' },
  { name: 'binomial', words: 'choose combination', tex: '\\binom{n}{k}', help: 'n choose k' },
  { name: 'vector', words: 'arrow', tex: '\\vec{v}', help: 'v with an arrow' },
  { name: 'quadratic formula', words: 'roots equation', tex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', help: 'the roots of ax² + bx + c' },
  { name: 'alpha', words: 'greek', tex: '\\alpha', help: 'greek letter' },
  { name: 'beta', words: 'greek', tex: '\\beta', help: 'greek letter' },
  { name: 'gamma', words: 'greek', tex: '\\gamma', help: 'greek letter' },
  { name: 'delta', words: 'greek change', tex: '\\Delta', help: 'greek letter, a change in' },
  { name: 'theta', words: 'greek angle', tex: '\\theta', help: 'greek letter, often an angle' },
  { name: 'lambda', words: 'greek', tex: '\\lambda', help: 'greek letter' },
  { name: 'mu', words: 'greek mean', tex: '\\mu', help: 'greek letter, often a mean' },
  { name: 'pi', words: 'greek circle', tex: '\\pi', help: 'greek letter, 3.14159…' },
  { name: 'sigma', words: 'greek deviation', tex: '\\sigma', help: 'greek letter, often a deviation' },
  { name: 'omega', words: 'greek', tex: '\\omega', help: 'greek letter' },
  { name: 'infinity', words: 'infinite', tex: '\\infty', help: 'without end' },
  { name: 'not equal', words: 'different neq', tex: 'a \\neq b', help: 'a is not b' },
  { name: 'less or equal', words: 'leq at most', tex: 'a \\leq b', help: 'a is at most b' },
  { name: 'greater or equal', words: 'geq at least', tex: 'a \\geq b', help: 'a is at least b' },
  { name: 'about equal', words: 'approximately approx', tex: 'a \\approx b', help: 'a is close to b' },
  { name: 'plus or minus', words: 'pm', tex: '\\pm', help: 'either sign' },
  { name: 'times', words: 'multiply cross', tex: 'a \\times b', help: 'a times b' },
  { name: 'arrow', words: 'to maps implies', tex: 'a \\to b', help: 'a goes to b' },
  { name: 'implies', words: 'then therefore', tex: 'p \\Rightarrow q', help: 'if p then q' },
  { name: 'element of', words: 'in member set', tex: 'x \\in A', help: 'x is in A' },
  { name: 'for all', words: 'every forall', tex: '\\forall x', help: 'for every x' },
  { name: 'there exists', words: 'some exists', tex: '\\exists x', help: 'for some x' },
];

export function matchMath(query, limit = 8) {
  const q = (query || '').toLowerCase().trim();
  if (!q) return MATH.slice(0, limit);
  return MATH
    .map((m) => {
      const name = m.name.toLowerCase();
      const score = name.startsWith(q) ? 3 : name.includes(q) ? 2 : m.words.includes(q) ? 1 : 0;
      return { m, score };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.m);
}

// Written math, not a sum and not a name: a backslash, or ^ and _ on letters
export const looksLikeTex = (q) => /\\[a-zA-Z]|[a-zA-Z0-9}]\s*[\^_]/.test(q || '');

import { assertInputSize, assertTableSize, assertHeaders, missingNumber, readDelimitedRecords } from './import-safety.js';
/**
 * QuartetLab Multi-Format Exporters & Zero-Backend URL State Serializer
 * Supports:
 *  - CSV / TSV (RFC 4180 compliant)
 *  - Reproducible R script (base lm + ggplot2 + Cook's Distance)
 *  - Reproducible Python script (pandas + scipy.stats + statsmodels)
 *  - TI-84 Plus / CE Calculator list assignment & LinReg(a+bx) command
 *  - LaTeX booktabs table (Computer Regression Output + Observation Diagnostics)
 *  - URL Hash State encoding/decoding for serverless GitHub Pages sharing
 */

function sanitizeIdentifier(raw, fallback = "var") {
  const cleaned = String(raw || fallback)
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `v_${cleaned}` : cleaned;
}

function uniqueExportIdentifiers(xLabel, yLabel) {
  let xVar = sanitizeIdentifier(xLabel, "x");
  let yVar = sanitizeIdentifier(yLabel, "y");
  if (xVar === yVar) {
    xVar = `${xVar}_x`;
    yVar = `${yVar}_y`;
  }
  return { xVar, yVar };
}

function formatFinite(value, digits) {
  return Number.isFinite(value) ? value.toFixed(digits) : "--";
}

function escapeLatex(value) {
  return String(value ?? "")
    .replace(/\\/g, "\u0000")
    .replace(/([&%$#_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/\u0000/g, "\\textbackslash{}");
}

// Script comments must not contain hard line breaks from shared metadata.
function safeScriptComment(value) {
  return String(value ?? "").replace(/[\r\n\u2028\u2029]/g, " ");
}

// JSON string literals have the required quote/backslash/newline escaping for R.
function safeRLiteral(value) {
  return JSON.stringify(String(value ?? "")).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

// Keep numerical columns numeric; quote formula-like imported labels/headers.
function escapeCsvCell(val) {
  let str = String(val ?? "");
  const trimmed = str.trimStart();
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed);
  if (!numeric && /^[=+\-@]/.test(trimmed)) str = "'" + str;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generate CSV text including raw coordinates and full regression diagnostics.
 * @param {object} meta
 * @param {object} diag
 * @param {number} decimals
 * @returns {string}
 */
export function exportToCSV(meta, diag, decimals = 4) {
  const xCol = meta.xLabel || "X";
  const yCol = meta.yLabel || "Y";
  const headers = [
    "obs_id",
    "label",
    xCol,
    yCol,
    "fitted_y",
    "residual",
    "leverage_h",
    "studentized_residual",
    "cooks_distance",
    "diagnostic_flag"
  ];
  const rows = [headers.map(escapeCsvCell).join(",")];
  for (const pt of diag.points) {
    rows.push(
      [
        pt.index + 1,
        pt.label || `Obs ${pt.index + 1}`,
        pt.x.toFixed(decimals),
        pt.y.toFixed(decimals),
        pt.yhat.toFixed(decimals),
        pt.residual.toFixed(decimals),
        pt.leverage.toFixed(decimals),
        pt.studentizedResidual.toFixed(decimals),
        pt.cooksD.toFixed(decimals),
        pt.primaryFlag
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return rows.join("\n");
}

/**
 * Generate reproducible R script for RStudio / Posit Cloud.
 * @param {object} meta
 * @param {object} diag
 * @param {number} decimals
 * @returns {string}
 */
export function exportToRScript(meta, diag, decimals = 4) {
  const { xVar, yVar } = uniqueExportIdentifiers(meta.xLabel, meta.yLabel);
  const xVals = diag.points.map((p) => p.x.toFixed(decimals)).join(", ");
  const yVals = diag.points.map((p) => p.y.toFixed(decimals)).join(", ");

  return [
    `# QuartetLab Reproducible R Script — ${safeScriptComment(meta.title || "Custom Dataset")}`,
    `# Summary: n = ${diag.n}, mean(X) = ${diag.meanX.toFixed(4)}, sd(X) = ${diag.sdX.toFixed(4)}, r = ${diag.r.toFixed(4)}`,
    ``,
    `${xVar} <- c(${xVals})`,
    `${yVar} <- c(${yVals})`,
    `df <- data.frame(${xVar} = ${xVar}, ${yVar} = ${yVar})`,
    ``,
    `# Ordinary Least Squares Fit & Summary Table`,
    `fit <- lm(${yVar} ~ ${xVar}, data = df)`,
    `summary(fit)`,
    ``,
    `# Diagnostic Table: Fitted, Residuals, Leverage (h_i), Studentized Resids, Cook's D`,
    `diagnostics <- data.frame(`,
    `  df,`,
    `  fitted = fitted(fit),`,
    `  residual = resid(fit),`,
    `  leverage = hatvalues(fit),`,
    `  studentized_resid = rstandard(fit),`,
    `  cooks_d = cooks.distance(fit)`,
    `)`,
    `print(round(diagnostics, ${decimals}))`,
    ``,
    `# Plot Scatter + OLS Line and Residual Plot`,
    `par(mfrow = c(1, 2))`,
    `plot(df$${xVar}, df$${yVar}, pch = 19, col = "#141619",`,
    `     xlab = ${safeRLiteral(`${meta.xLabel || "X"} (${meta.xUnit || ""})`)}, ylab = ${safeRLiteral(`${meta.yLabel || "Y"} (${meta.yUnit || ""})`)},`,
    `     main = "Scatter Plot & OLS Fit")`,
    `abline(fit, col = "#0F6E56", lwd = 2)`,
    `plot(fitted(fit), resid(fit), pch = 19, col = "#D9381E",`,
    `     xlab = "Fitted Values", ylab = "Residuals", main = "Residual Plot")`,
    `abline(h = 0, lty = 2, col = "#525866")`
  ].join("\n");
}

/**
 * Generate reproducible Python script using pandas and scipy/statsmodels.
 * @param {object} meta
 * @param {object} diag
 * @param {number} decimals
 * @returns {string}
 */
export function exportToPythonScript(meta, diag, decimals = 4) {
  const { xVar, yVar } = uniqueExportIdentifiers(meta.xLabel, meta.yLabel);
  const xVals = diag.points.map((p) => Number(p.x.toFixed(decimals))).join(", ");
  const yVals = diag.points.map((p) => Number(p.y.toFixed(decimals))).join(", ");

  return [
    `# QuartetLab Reproducible Python Script — ${safeScriptComment(meta.title || "Custom Dataset")}`,
    `import numpy as np`,
    `import pandas as pd`,
    `from scipy import stats`,
    ``,
    `df = pd.DataFrame({`,
    `    "${xVar}": [${xVals}],`,
    `    "${yVar}": [${yVals}]`,
    `})`,
    ``,
    `res = stats.linregress(df["${xVar}"], df["${yVar}"])`,
    `print(f"OLS Equation: y_hat = {res.intercept:.4f} + {res.slope:.4f} * x")`,
    `print(f"Pearson r = {res.rvalue:.4f}, R^2 = {res.rvalue**2:.4f}, p-value = {res.pvalue:.4g}")`,
    ``,
    `df["fitted"] = res.intercept + res.slope * df["${xVar}"]`,
    `df["residual"] = df["${yVar}"] - df["fitted"]`,
    `print(df.round(${decimals}))`
  ].join("\n");
}

/**
 * Generate TI-84 Plus / CE calculator list entry command for classroom entry.
 * @param {object} meta
 * @param {object} diag
 * @param {number} decimals
 * @returns {string}
 */
export function exportToTI84Command(meta, diag, decimals = 3) {
  const xList = diag.points.map((p) => Number(p.x.toFixed(decimals))).join(",");
  const yList = diag.points.map((p) => Number(p.y.toFixed(decimals))).join(",");
  return [
    `REM TI-84 Plus / CE List Entry (${safeScriptComment(meta.title || "QuartetLab Dataset")})`,
    `{${xList}}->L1`,
    `{${yList}}->L2`,
    `LinReg(a+bx) L1,L2,Y1`,
    `REM Expected Output: a = ${diag.intercept.toFixed(4)}, b = ${diag.slope.toFixed(4)}, r = ${diag.r.toFixed(4)}, r^2 = ${diag.r2.toFixed(4)}`
  ].join("\n");
}

/**
 * Generate a publication-ready LaTeX booktabs computer regression output table.
 * @param {object} meta
 * @param {object} diag
 * @returns {string}
 */
export function exportToLaTeXTable(meta, diag) {
  const fmtP = (p) => {
    if (!Number.isFinite(p)) return "--";
    return p < 0.0001 ? "< 0.0001" : p.toFixed(4);
  };
  const xLabel = escapeLatex(meta.xLabel || "X");
  const yLabel = escapeLatex(meta.yLabel || "Y");
  return [
    `% QuartetLab LaTeX Computer Regression Output (requires \\usepackage{booktabs})`,
    `\\begin{table}[htbp]`,
    `\\centering`,
    `\\caption{Ordinary Least Squares Regression: ${yLabel} on ${xLabel} ($n = ${diag.n}$)}`,
    `\\begin{tabular}{lrrrr}`,
    `\\toprule`,
    `Predictor & Coef & SE Coef & $T$ & $P$ \\\\`,
    `\\midrule`,
    `Constant & ${formatFinite(diag.intercept, 4)} & ${formatFinite(diag.seIntercept, 4)} & ${formatFinite(diag.tIntercept, 2)} & ${fmtP(diag.pIntercept)} \\\\`,
    `${xLabel} & ${formatFinite(diag.slope, 4)} & ${formatFinite(diag.seSlope, 4)} & ${formatFinite(diag.tSlope, 2)} & ${fmtP(diag.pSlope)} \\\\`,
    `\\midrule`,
    `\\multicolumn{5}{l}{$S = ${formatFinite(diag.sResid, 4)} \\quad R\\text{-Sq} = ${formatFinite(diag.r2 * 100, 2)}\\% \\quad R\\text{-Sq(adj)} = ${formatFinite(diag.r2Adj * 100, 2)}\\%$} \\\\`,
    `\\bottomrule`,
    `\\end{tabular}`,
    `\\end{table}`
  ].join("\n");
}

/**
 * Parse user-pasted CSV or whitespace-delimited text into points.
 * @param {string} rawText
 * @returns {{points: Array<{id: string, label: string, x: number, y: number}>, xLabel?: string, yLabel?: string, errors: string[]}}
 */
export function parseDelimitedText(rawText) {
  try {
    assertInputSize(rawText);
    const text = String(rawText || '').trim();
    const records = (/[,;\t]/.test(text)
      ? readDelimitedRecords(text).records
      : text.split(/\r\n|\n|\r/).filter(line => line.trim() && !line.trim().startsWith('#')).map(line => line.trim().split(/\s+/))
    ).filter(row => row.length && !String(row[0] ?? '').trim().startsWith('#'));
    const first = records[0] || [];
    if (![2,3].includes(first.length)) throw new Error('Provide X, Y columns, optionally preceded by a Label column.');
    const offset = first.length === 3 ? 1 : 0;
    const hasHeader = first.slice(offset).every(value => !Number.isFinite(missingNumber(value)));
    const rows = records.slice(hasHeader ? 1 : 0);
    assertTableSize(rows.length, first.length);
    const points = rows.map((row, i) => {
      if (row.length !== first.length) throw new Error(`Row ${i + 1}: column count does not match the first row.`);
      const x = missingNumber(row[offset]), y = missingNumber(row[offset+1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`Row ${i + 1}: X and Y must both be finite numbers. Missing coordinates cannot be plotted.`);
      return {id:`imp_${i+1}`, label:offset ? row[0] : `Obs ${i+1}`, x, y};
    });
    return {points, errors:[], xLabel:hasHeader ? first[offset] : undefined, yLabel:hasHeader ? first[offset+1] : undefined};
  } catch (error) { return {points:[], errors:[error.message]}; }
}

/**
 * Encode dataset state into a URL-safe hash string for serverless sharing.
 * @param {object} state
 * @returns {string}
 */
const MAX_SHARE_HASH_CHARS = 8192;

export function encodeStateToHash(state) {
  if (!Array.isArray(state.points) || state.points.length < 3 ||
      state.points.some(p => !p || typeof p.x !== "number" || typeof p.y !== "number" ||
        !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    throw new Error("Share links require at least three observations with finite X/Y coordinates.");
  }
  const payload = {
    v: 1,
    t: state.title || "Custom Dataset",
    xl: state.xLabel || "X",
    xu: state.xUnit || "",
    yl: state.yLabel || "Y",
    yu: state.yUnit || "",
    cp: state.contextPrompt || "",
    pts: state.points.map(p => [p.x, p.y, p.label || ""])
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  if (b64.length + 6 > MAX_SHARE_HASH_CHARS) {
    throw new Error("Dataset is too large for a reliable share URL. Use CSV export instead.");
  }
  return `state=${b64}`;
}

/**
 * Decode a URL hash string back into a QuartetLab dataset state.
 * @param {string} hashString
 * @returns {object|null}
 */
export function decodeStateFromHash(hashString) {
  try {
    const clean = String(hashString || "").replace(/^#/, "");
    if (clean.length > MAX_SHARE_HASH_CHARS) return null;
    const match = clean.match(/(?:^|&)state=([A-Za-z0-9_-]+)/);
    if (!match) return null;
    let b64 = match[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4 !== 0) b64 += "=";
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || !Array.isArray(parsed.pts) || parsed.pts.length < 3 ||
        parsed.pts.some(tuple => !Array.isArray(tuple) || tuple.length < 2 ||
          typeof tuple[0] !== "number" || typeof tuple[1] !== "number" ||
          !Number.isFinite(tuple[0]) || !Number.isFinite(tuple[1]))) {
      return null;
    }
    return {
      title: String(parsed.t || "Shared Dataset"),
      xLabel: String(parsed.xl || "X"),
      xUnit: String(parsed.xu || ""),
      yLabel: String(parsed.yl || "Y"),
      yUnit: String(parsed.yu || ""),
      contextPrompt: String(parsed.cp || ""),
      points: parsed.pts.map((tuple, idx) => ({
        id: `sh_${idx + 1}`,
        x: Number(tuple[0]),
        y: Number(tuple[1]),
        label: tuple[2] ? String(tuple[2]) : `Obs ${idx + 1}`
      }))
    };
  } catch (_err) {
    return null;
  }
}

#!/usr/bin/env node
/**
 * PetTrail design check (task C3).
 *
 * Fails on colours or fonts outside the tokens in docs/design.md, gradients,
 * shadows, rounded corners (map pins and search rings excepted) and emoji in
 * app/ and ui/.
 *
 * Zero dependencies. Run from the repository root:
 *
 *   node tools/design-check/design-check.mjs
 *
 * Exits 0 when clean, 1 with a file:line list of violations otherwise.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCANNED_EXTENSIONS = new Set([".css", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".next", ".turbo", "coverage"]);
export const SCAN_DIRECTORIES = ["app", "ui"];

// Colour tokens from docs/design.md. Colours outside this palette fail; the
// palette itself may be spelled out only in ui/tokens.css.
export const TOKEN_HEXES = [
  "#14161a", // --ink
  "#f1f2ee", // --paper
  "#ffe23d", // --flyer
  "#1f46c7", // --trail
  "#50545c", // --muted
  "#c9ccc4", // --rule
  "#dfe1da", // --slot
  "#ffffff", // --field
  "#e4e6df", // --map-ground
  "#cbd6c4", // --map-park
];

// Families allowed on top of the var(--type-*) stacks (docs/design.md "Type").
const ALLOWED_FONT_FAMILIES = new Set([
  "big shoulders display",
  "arial narrow",
  "ibm plex sans",
  "ibm plex mono",
  "sans-serif",
  "monospace",
]);

// next/font functions wired in app/layout.tsx. Any other family is off-design.
export const ALLOWED_NEXT_FONTS = new Set(["Big_Shoulders", "IBM_Plex_Sans", "IBM_Plex_Mono"]);

// The only components allowed to be circular: map pins and search rings.
const CIRCLE_FILES = new Set(["ui/MapPin.tsx", "ui/SearchRing.tsx"]);
const CIRCLE_SELECTOR = /(?:^|[\s,}])[^{}]*?(?:map-pin|search-ring)[\w-]*(?=[\s,{.:]|$)/;

const HEX_COLOUR = /#[0-9a-fA-F]{3,8}\b/g;
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?)\s*\(/gi;
const FONT_FAMILY = /(?:font-family|fontFamily)\s*:\s*([^;}\n]+)/g;
const NEXT_FONT_IMPORT = /import\s*\{([^}]*)\}\s*from\s*["']next\/font\/(google|local)["']/g;
const GRADIENT = /gradient\s*\(/gi;
const SHADOW = /\b(?:box|text|drop)-shadow\b/gi;
const CSS_BLOCK = /([^{}]+)\{([^{}]*)\}/g;
const BORDER_RADIUS_DECLARATION = /border-radius\s*:\s*([^;]+);/g;
const INLINE_BORDER_RADIUS = /borderRadius\s*:\s*([^,}\n]+)/g;
const ROUNDED_CLASS = /\brounded-[a-z0-9]+\b/gi;
const EMOJI = /\p{Extended_Pictographic}/gu;

function isAllowedFontValue(value) {
  return String(value)
    .split(",")
    .every((part) => {
      const normalised = part.trim().replace(/!important\s*$/, "").trim().toLowerCase();
      if (!normalised) return true;
      if (/^var\(--(type|font)-[\w-]+\)$/.test(normalised)) return true;
      return ALLOWED_FONT_FAMILIES.has(normalised.replace(/^["']|["']$/g, ""));
    });
}

function isZero(value) {
  return /^(["'`])?0\1?$/.test(String(value).trim());
}

/** Scan one file's text. relPath is relative to the repository root, because
 * the pin/ring and token-file exceptions are path based. */
export function scanFile(relPath, content) {
  const violations = [];
  const lineOf = (index) => content.slice(0, index).split("\n").length;
  const report = (rule, index, message) => {
    violations.push({ file: relPath, line: lineOf(index), rule, message });
  };

  // Rule: colours outside the tokens (hex and rgb/hsl functions).
  for (const match of content.matchAll(HEX_COLOUR)) {
    if (relPath === "ui/tokens.css") break; // the token definitions themselves
    if (TOKEN_HEXES.includes(match[0].toLowerCase())) continue;
    report("colour", match.index, `off-token colour ${match[0]}; use a var(--token) from docs/design.md`);
  }
  for (const match of content.matchAll(COLOUR_FUNCTION)) {
    if (relPath === "ui/tokens.css") break;
    report("colour", match.index, `off-token colour function ${match[0]}; use a var(--token) from docs/design.md`);
  }

  // Rule: fonts outside the tokens.
  for (const match of content.matchAll(FONT_FAMILY)) {
    if (!isAllowedFontValue(match[1])) {
      report("font", match.index, `off-token font stack ${match[1].trim()}; use var(--type-*)`);
    }
  }
  for (const match of content.matchAll(NEXT_FONT_IMPORT)) {
    const names = match[1].split(",").map((name) => name.split(/\s+as\s+/)[0].trim()).filter(Boolean);
    for (const name of names) {
      if (match[2] === "local" || !ALLOWED_NEXT_FONTS.has(name)) {
        report("font", match.index, `off-token next/font family ${name}; use Big Shoulders, IBM Plex Sans or IBM Plex Mono`);
      }
    }
  }

  // Rule: gradients.
  for (const match of content.matchAll(GRADIENT)) {
    report("gradient", match.index, "gradients are not in the design; use flat colour");
  }

  // Rule: shadows.
  for (const match of content.matchAll(SHADOW)) {
    report("shadow", match.index, "shadows are not in the design; use solid 2 px borders");
  }

  // Rule: rounded corners, except map pins and search rings.
  if (relPath.endsWith(".css")) {
    for (const block of content.matchAll(CSS_BLOCK)) {
      const selector = block[1].trim();
      for (const radius of block[2].matchAll(BORDER_RADIUS_DECLARATION)) {
        const value = radius[1].trim();
        if (isZero(value)) continue;
        if (value === "50%" && CIRCLE_SELECTOR.test(selector)) continue;
        const index = block.index + block[0].indexOf(radius[0]);
        report("rounded", index, `rounded corner ${value} outside a map pin or search ring`);
      }
    }
  } else {
    for (const match of content.matchAll(INLINE_BORDER_RADIUS)) {
      if (isZero(match[1])) continue;
      if (CIRCLE_FILES.has(relPath)) continue;
      report("rounded", match.index, `rounded corner ${match[1].trim()} outside a map pin or search ring`);
    }
    for (const match of content.matchAll(ROUNDED_CLASS)) {
      report("rounded", match.index, `rounded utility class ${match[0]}; corners are square`);
    }
  }

  // Rule: emoji.
  for (const match of content.matchAll(EMOJI)) {
    report("emoji", match.index, `emoji ${match[0]}; the design uses words and colour, never emoji`);
  }

  return violations;
}

async function walk(root, directory, files) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return; // a scanned directory may not exist yet
    throw error;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".") || SKIPPED_DIRECTORIES.has(entry.name)) continue;
      await walk(root, full, files);
    } else if (SCANNED_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
}

/** Scan the given directories of a repository root and return every violation. */
export async function scanTree(root, directories = SCAN_DIRECTORIES) {
  const files = [];
  for (const directory of directories) {
    await walk(root, path.join(root, directory), files);
  }
  const violations = [];
  for (const file of files.sort()) {
    const content = await readFile(path.join(root, file), "utf8");
    violations.push(...scanFile(file, content));
  }
  return violations;
}

export function formatViolations(violations) {
  return violations.map((v) => `${v.file}:${v.line}: [${v.rule}] ${v.message}`);
}

async function main() {
  const directories = process.argv.slice(2).length ? process.argv.slice(2) : SCAN_DIRECTORIES;
  const violations = await scanTree(process.cwd(), directories);
  if (violations.length) {
    console.error(`design check failed: ${violations.length} violation(s) in ${directories.join(" and ")}`);
    for (const line of formatViolations(violations)) console.error("  " + line);
    process.exit(1);
  }
  console.log(`design check passed: ${directories.join(" and ")} follow docs/design.md.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

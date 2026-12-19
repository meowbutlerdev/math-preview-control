const { DEFAULT_PATTERN_PRESETS } = require('./constants');
const {
  parseCustomIgnorePatterns,
  compileCustomRegexPattern,
  normalizePatternPresets,
  getEffectiveCustomPatterns,
} = require('./utils');

// --- Smart pattern detection & inline/block math scanning ---

function countPrecedingBackslashes(text, index) {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count;
}

function isEscaped(text, index) {
  return countPrecedingBackslashes(text, index) % 2 === 1;
}

function isFormatSpecifierDollar(text, dollarIndex) {
  // Matches POSIX / Swift / printf positional specifiers like %1$@, %2$u, %1$lld, %1$.2f
  const prefix = text.slice(Math.max(0, dollarIndex - 12), dollarIndex);
  return /%\d+$/.test(prefix);
}

function isPhpPerlVariableDollar(text, dollarIndex) {
  const rest = text.slice(dollarIndex);
  // PHP object property access: $this->prop, $user->name
  if (/^\$[a-z][A-Za-z0-9_]*->[A-Za-z_]/.test(rest)) return true;
  // PHP array/map access with string key: $arr['key'], $config["host"]
  if (/^\$[a-zA-Z_][A-Za-z0-9_]*\[['"][^'"\]]+['"]\]/.test(rest)) return true;
  return false;
}

function isShellVariableDollar(text, dollarIndex, presets = DEFAULT_PATTERN_PRESETS) {
  const p = normalizePatternPresets(presets);
  if (p.phpPerl && isPhpPerlVariableDollar(text, dollarIndex)) return true;
  if (!p.shell) return false;
  const rest = text.slice(dollarIndex);
  // ${VAR}, ${app.name}, or $(cmd)
  if (/^\$\{[A-Za-z_][A-Za-z0-9_.-]*\}/.test(rest)) return true;
  if (/^\$\(/.test(rest)) return true;
  // PowerShell scoped variables: $env:PATH, $global:var
  if (/^\$[A-Za-z_][A-Za-z0-9_]*:[A-Za-z0-9_]+/.test(rest)) return true;
  // Shell path variables: $home/bin, $dir/file.txt
  if (/^\$[a-z][A-Za-z0-9_]{1,}\/[A-Za-z0-9_.-]+/.test(rest)) return true;
  // $HOME, $API_KEY, $_TEMP, $_var (2+ uppercase or leading underscore followed by delimiter/end)
  if (/^\$(?:[A-Z][A-Z0-9_]{1,}|_[A-Za-z0-9_]+)(?=$|[\s/\\.,:;!?)'"\]}>])/.test(rest)) {
    return true;
  }
  // Regex capture groups followed by non-math delimiter/end: ($1), '$1', $1, $1/foo, $1.
  if (/^\$\d{1,2}(?=$|[/\\,;!?)'"\]}>]|\.(?=$|\s))/.test(rest)) {
    return true;
  }
  return false;
}

function isPrefixedCurrencyDollar(text, dollarIndex) {
  if (dollarIndex <= 0) return false;
  const prefix = text.slice(Math.max(0, dollarIndex - 3), dollarIndex);
  // 2-letter currency prefixes: US$, CA$, AU$, NZ$, HK$, NT$, TW$, SG$, MX$
  if (/(?:^|[^A-Za-z])(?:US|CA|AU|NZ|HK|NT|TW|SG|MX)$/.test(prefix)) {
    return true;
  }
  // 1-letter currency prefixes (require following digit to avoid math variables like $A$ or $S$): S$30, R$50, C$20, A$15
  if (
    /\d/.test(text[dollarIndex + 1] || '') &&
    /(?:^|[^A-Za-z0-9_])(?:S|R|C|A|B|Z)$/.test(prefix)
  ) {
    return true;
  }
  return false;
}

function findCustomIgnoredMatch(text, dollarIndex, customPatterns) {
  if (typeof text !== 'string' || !Array.isArray(customPatterns) || customPatterns.length === 0) {
    return null;
  }
  for (const token of customPatterns) {
    if (typeof token !== 'string' || token.length < 2) continue;
    if (token[0] === '/') {
      const regex = compileCustomRegexPattern(token);
      if (!regex) continue;
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(text)) !== null) {
        const matchStart = match.index;
        const matchEnd = matchStart + match[0].length;
        if (match[0].length === 0) {
          regex.lastIndex += 1;
          continue;
        }
        if (matchStart > dollarIndex) break;
        if (matchStart <= dollarIndex && dollarIndex < matchEnd) {
          return { start: matchStart, end: matchEnd, pattern: token, isRegex: true };
        }
      }
      continue;
    }
    if (token[0] !== '$') continue;
    if (!text.startsWith(token, dollarIndex)) continue;
    if (/[A-Za-z0-9_]$/.test(token)) {
      const nextChar = text[dollarIndex + token.length] || '';
      if (/[A-Za-z0-9_]/.test(nextChar)) continue;
    } else if (token === '$.') {
      // Require an identifier after '$.' (e.g. $.ajax) so sentence-ending '$x^2$.' stays valid math.
      const nextChar = text[dollarIndex + token.length] || '';
      if (!/[A-Za-z_$]/.test(nextChar)) continue;
    }
    return { start: dollarIndex, end: dollarIndex + token.length, pattern: token, isRegex: false };
  }
  return null;
}

function isCustomIgnoredDollar(text, dollarIndex, customPatterns) {
  return Boolean(findCustomIgnoredMatch(text, dollarIndex, customPatterns));
}

function isCurrencyAmountStart(text, dollarIndex) {
  if (isPrefixedCurrencyDollar(text, dollarIndex)) return true;
  const rest = text.slice(dollarIndex);
  // Comma-formatted currency: $1,200.50
  if (/^\$\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?(?=$|[\s/.,:;!?)'"\]}>])/.test(rest)) {
    return true;
  }
  // Unit-suffixed currency: $19/mo, $190/yr, $10k, $5M, $20 USD
  if (/^\$\d+(?:\.\d{1,2})?(?:\/(?:mo|yr|wk|day|hr|month|year|week|hour)|[kKmMbB]\b|\s*(?:USD|KRW|EUR|GBP|JPY|CAD|AUD)\b)/.test(rest)) {
    return true;
  }
  // Exact 2-decimal price not followed by math operators: $19.99
  if (/^\$\d+\.\d{2}(?=$|[\s/,:;!?)'"\]}>]|\.(?=$|\s))(?!\s*[+\-*/=<>^_\\])/.test(rest)) {
    return true;
  }
  // Currency range start: $5 ~ $10, $10 - $20, $5 to $10
  if (/^\$\d+(?:,\d{3})*(?:\.\d{1,2})?\s*(?:~|-|–|—|to)\s*\$\d+/i.test(rest)) {
    return true;
  }
  // Currency range end (second amount in a range like $5 ~ $10)
  const prefix = text.slice(Math.max(0, dollarIndex - 28), dollarIndex);
  if (
    /\$\d+(?:,\d{3})*(?:\.\d{1,2})?\s*(?:~|-|–|—|to)\s*$/i.test(prefix) &&
    /^\$\d+(?:,\d{3})*(?:\.\d{1,2})?(?=$|[\s/.,:;!?)'"\]}>])/.test(rest)
  ) {
    return true;
  }
  return false;
}

function isLikelyNonMathContent(tex) {
  if (typeof tex !== 'string') return true;
  const trimmed = tex.trim();
  if (!trimmed) return true;
  // Contains positional format specifier tail like @' into %2
  if (/^[@a-zA-Z0-9._-]+['"]?\s+/.test(trimmed) && /%\d+$/.test(trimmed)) return true;
  // Looks like currency prose span: "19/mo or " or "10 to " or "10 ~ "
  if (/^\d+(?:[.,]\d+)?(?:\s*(?:\/(?:mo|yr|month|year)|to|or|and|~|-|–|—)\s*)/i.test(trimmed)) {
    if (!/[\\^_{}=<>]/.test(trimmed)) return true;
  }
  return false;
}

function classifyNonMathDollarReason(
  lineText,
  dollarIndex,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  const p = normalizePatternPresets(presets);
  const effectivePatterns = getEffectiveCustomPatterns(customPatterns, p);
  if (isCustomIgnoredDollar(lineText, dollarIndex, effectivePatterns)) return 'custom-prefix';
  if (p.localization && isFormatSpecifierDollar(lineText, dollarIndex)) return 'format-specifier';
  if (p.currency && isPrefixedCurrencyDollar(lineText, dollarIndex)) return 'prefixed-currency';
  if (p.currency && isCurrencyAmountStart(lineText, dollarIndex)) return 'currency';
  if (isShellVariableDollar(lineText, dollarIndex, p)) return 'shell-variable';
  return 'unmatched-dollar';
}

function findInlineMathInLine(
  lineText,
  lineFrom,
  useSmartFilter = true,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  if (typeof lineText !== 'string' || !lineText.includes('$')) return [];
  const p = normalizePatternPresets(presets);
  const effectivePatterns = useSmartFilter
    ? getEffectiveCustomPatterns(customPatterns, p)
    : [];
  const matches = [];
  let i = 0;

  while (i < lineText.length) {
    const ch = lineText[i];

    // Skip inline code spans (`...`).
    if (ch === '`' && !isEscaped(lineText, i)) {
      let ticks = 1;
      while (i + ticks < lineText.length && lineText[i + ticks] === '`') ticks += 1;
      const closeIndex = lineText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '$' && !isEscaped(lineText, i)) {
      if (lineText[i + 1] === '$') {
        i += 2;
        continue;
      }

      if (
        useSmartFilter &&
        ((p.localization && isFormatSpecifierDollar(lineText, i)) ||
          isShellVariableDollar(lineText, i, p) ||
          (p.currency && isCurrencyAmountStart(lineText, i)) ||
          isCustomIgnoredDollar(lineText, i, effectivePatterns))
      ) {
        i += 1;
        continue;
      }

      const nextChar = lineText[i + 1];
      if (nextChar && !/\s/.test(nextChar)) {
        let j = i + 1;
        let foundClose = -1;
        while (j < lineText.length) {
          if (
            lineText[j] === '$' &&
            !isEscaped(lineText, j) &&
            lineText[j - 1] &&
            !/\s/.test(lineText[j - 1]) &&
            !(lineText[j + 1] && /\d/.test(lineText[j + 1])) &&
            !(useSmartFilter && p.localization && isFormatSpecifierDollar(lineText, j)) &&
            !(useSmartFilter && p.currency && isPrefixedCurrencyDollar(lineText, j)) &&
            !(useSmartFilter && isCustomIgnoredDollar(lineText, j, effectivePatterns))
          ) {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose !== -1 && foundClose > i + 1) {
          const tex = lineText.slice(i + 1, foundClose);
          if (!useSmartFilter || !isLikelyNonMathContent(tex)) {
            matches.push({
              from: lineFrom + i,
              to: lineFrom + foundClose + 1,
              tex,
              display: false,
            });
          }
          i = foundClose + 1;
          continue;
        }
      }
    }

    i += 1;
  }

  return matches;
}

function stripBlockquotePrefix(text) {
  if (typeof text !== 'string') return { prefix: '', content: '', quoteDepth: 0 };
  const match = text.match(/^(\s*(?:>\s*)+)(.*)$/);
  if (!match) return { prefix: '', content: text, quoteDepth: 0 };
  const prefix = match[1];
  const quoteDepth = (prefix.match(/>/g) || []).length;
  return { prefix, content: match[2], quoteDepth };
}

function findDisplayMathBlocks(doc) {
  const blocks = [];
  const totalLines = doc.lines;
  let lineNo = 1;

  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  while (lineNo <= totalLines) {
    const line = doc.line(lineNo);
    const { prefix, content, quoteDepth } = stripBlockquotePrefix(line.text);
    const trimmed = content.trim();

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        lineNo += 1;
        continue;
      }
    }

    if (inFence) {
      lineNo += 1;
      continue;
    }

    // Single-line display math block: $$...$$ (including inside callouts/blockquotes)
    const singleLineMatch = content.match(/^\s*\$\$(.+?)\$\$\s*$/);
    if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
      blocks.push({
        from: quoteDepth > 0 ? line.from + prefix.length : line.from,
        to: line.to,
        lineNumber: lineNo,
        tex: singleLineMatch[1].trim(),
        display: true,
        inBlockquote: quoteDepth > 0,
        isMultiline: false,
      });
      lineNo += 1;
      continue;
    }

    // Multi-line display math block: opening $$ on its own line (including inside callouts/blockquotes).
    if (/^\s*\$\$\s*$/.test(content)) {
      let endLineNo = -1;
      const bodyLines = [];
      for (let j = lineNo + 1; j <= totalLines; j += 1) {
        const nextLine = doc.line(j);
        if (quoteDepth > 0) {
          const nextQuote = stripBlockquotePrefix(nextLine.text);
          if (nextQuote.quoteDepth < quoteDepth) {
            break;
          }
          if (/^\s*\$\$\s*$/.test(nextQuote.content)) {
            endLineNo = j;
            break;
          }
          bodyLines.push(nextQuote.content);
        } else {
          if (/^\s*\$\$\s*$/.test(nextLine.text)) {
            endLineNo = j;
            break;
          }
          bodyLines.push(nextLine.text);
        }
      }

      if (endLineNo !== -1) {
        const tex = bodyLines.join('\n').trim();
        if (tex.length > 0) {
          blocks.push({
            from: quoteDepth > 0 ? line.from + prefix.length : line.from,
            to: doc.line(endLineNo).to,
            lineNumber: lineNo,
            tex,
            display: true,
            inBlockquote: quoteDepth > 0,
            isMultiline: true,
          });
        }
        lineNo = endLineNo + 1;
        continue;
      }
    }

    lineNo += 1;
  }

  return blocks;
}

function isTableDelimiterLine(line) {
  if (typeof line !== 'string') return false;
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('-')) return false;
  if (!trimmed.includes('|')) {
    return /^:?-{1,}:?$/.test(trimmed);
  }
  return /^\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?$/.test(trimmed);
}

function isTableCandidateLine(line) {
  if (typeof line !== 'string') return false;
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^(`{3,}|~{3,})/.test(trimmed)) return false;
  return trimmed.includes('|');
}

function isStreamTableLine(lineText) {
  if (typeof lineText !== 'string') return false;
  const trimmed = lineText.trim();
  if (!trimmed) return false;
  if (/^(`{3,}|~{3,})/.test(trimmed)) return false;
  if (isTableDelimiterLine(trimmed)) return true;
  if (trimmed.startsWith('|') && trimmed.indexOf('|', 1) !== -1) return true;
  return false;
}

function findTableLineNumbers(doc) {
  const tableLines = new Set();
  const totalLines = doc.lines;
  let lineNo = 1;

  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  while (lineNo <= totalLines) {
    const rawTrimmed = doc.line(lineNo).text.trim();
    const fenceTrimmed = stripBlockquotePrefix(doc.line(lineNo).text).content.trim();
    const fenceMatch = fenceTrimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && fenceTrimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        lineNo += 1;
        continue;
      }
    }

    if (
      !inFence &&
      lineNo > 1 &&
      isTableDelimiterLine(rawTrimmed) &&
      isTableCandidateLine(doc.line(lineNo - 1).text)
    ) {
      tableLines.add(lineNo - 1);
      tableLines.add(lineNo);
      let nextLine = lineNo + 1;
      while (nextLine <= totalLines && isTableCandidateLine(doc.line(nextLine).text)) {
        tableLines.add(nextLine);
        nextLine += 1;
      }
      lineNo = nextLine;
      continue;
    }

    lineNo += 1;
  }

  return tableLines;
}

function findNonTableInlineMath(
  doc,
  blockRanges,
  useSmartFilter,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
  precomputedTableLines = null,
) {
  const tableLines = precomputedTableLines || findTableLineNumbers(doc);
  const matches = [];
  const totalLines = doc.lines;
  let lineNo = 1;

  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let blockIdx = 0;

  while (lineNo <= totalLines) {
    const line = doc.line(lineNo);
    const trimmed = stripBlockquotePrefix(line.text).content.trim();

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        lineNo += 1;
        continue;
      }
    }

    if (!inFence && !tableLines.has(lineNo) && line.text.includes('$')) {
      while (blockIdx < blockRanges.length && blockRanges[blockIdx].to < line.from) {
        blockIdx += 1;
      }
      const insideBlock =
        blockIdx < blockRanges.length && blockRanges[blockIdx].from <= line.to;
      if (!insideBlock) {
        for (const m of findInlineMathInLine(line.text, line.from, useSmartFilter, customPatterns, presets)) {
          matches.push(m);
        }
      }
    }

    lineNo += 1;
  }

  return matches;
}

function findInlineDisplayMathInLine(lineText, lineFrom) {
  if (typeof lineText !== 'string' || !lineText.includes('$$')) return [];
  const matches = [];
  let i = 0;

  while (i < lineText.length - 1) {
    const ch = lineText[i];

    // Skip inline code spans (`...`).
    if (ch === '`' && !isEscaped(lineText, i)) {
      let ticks = 1;
      while (i + ticks < lineText.length && lineText[i + ticks] === '`') ticks += 1;
      const closeIndex = lineText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '$' && lineText[i + 1] === '$' && !isEscaped(lineText, i)) {
      let j = i + 2;
      let foundClose = -1;
      while (j < lineText.length - 1) {
        if (lineText[j] === '$' && lineText[j + 1] === '$' && !isEscaped(lineText, j)) {
          foundClose = j;
          break;
        }
        j += 1;
      }
      if (foundClose !== -1) {
        const tex = lineText.slice(i + 2, foundClose).trim();
        if (tex.length > 0) {
          matches.push({
            from: lineFrom + i,
            to: lineFrom + foundClose + 2,
            tex,
            display: true,
            isInlineDisplay: true,
          });
        }
        i = foundClose + 2;
        continue;
      }
      i += 2;
      continue;
    }

    i += 1;
  }

  return matches;
}

function findInlineDisplayMath(doc, blockRanges = [], precomputedTableLines = null) {
  const tableLines = precomputedTableLines || findTableLineNumbers(doc);
  const matches = [];
  const totalLines = doc.lines;
  let lineNo = 1;

  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let blockIdx = 0;

  while (lineNo <= totalLines) {
    const line = doc.line(lineNo);
    const trimmed = stripBlockquotePrefix(line.text).content.trim();

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        lineNo += 1;
        continue;
      }
    }

    if (!inFence && !tableLines.has(lineNo) && line.text.includes('$$')) {
      while (blockIdx < blockRanges.length && blockRanges[blockIdx].to < line.from) {
        blockIdx += 1;
      }
      const insideBlock =
        blockIdx < blockRanges.length && blockRanges[blockIdx].from <= line.to;
      if (!insideBlock) {
        for (const m of findInlineDisplayMathInLine(line.text, line.from)) {
          matches.push(m);
        }
      }
    }

    lineNo += 1;
  }

  return matches;
}

function findDollarHintSpanInLine(
  lineText,
  dollarIndex,
  reason,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  let start = dollarIndex;
  let end = dollarIndex + 1;

  if (reason === 'custom-prefix') {
    const effectivePatterns = getEffectiveCustomPatterns(customPatterns, presets);
    const customMatch = findCustomIgnoredMatch(lineText, dollarIndex, effectivePatterns);
    if (customMatch && customMatch.isRegex) {
      return { start: customMatch.start, end: customMatch.end };
    }
  }

  if (reason === 'format-specifier') {
    const prefix = lineText.slice(Math.max(0, dollarIndex - 12), dollarIndex);
    const m = prefix.match(/%\d+$/);
    if (m) start = dollarIndex - m[0].length;
    const tail = lineText.slice(dollarIndex + 1).match(/^[A-Za-z0-9.@_-]{1,8}/);
    if (tail) end = dollarIndex + 1 + tail[0].length;
    return { start, end };
  }

  if (reason === 'prefixed-currency') {
    const prefix = lineText.slice(Math.max(0, dollarIndex - 3), dollarIndex);
    const m = prefix.match(/(?:US|CA|AU|NZ|HK|NT|TW|SG|MX|S|R|C|A|B|Z)$/);
    if (m) start = dollarIndex - m[0].length;
    const tail = lineText.slice(dollarIndex + 1).match(/^\d+(?:,\d{3})*(?:\.\d+)?(?:\/[A-Za-z]+|[kKmMbB])?/);
    if (tail) end = dollarIndex + 1 + tail[0].length;
    return { start, end };
  }

  if (reason === 'currency') {
    const tail = lineText.slice(dollarIndex + 1).match(/^\d+(?:,\d{3})*(?:\.\d+)?(?:\/(?:mo|yr|wk|day|hr|month|year|week|hour)|[kKmMbB])?/);
    if (tail) end = dollarIndex + 1 + tail[0].length;
    return { start, end };
  }

  if (reason === 'shell-variable' || reason === 'custom-prefix') {
    const tail = lineText.slice(dollarIndex + 1).match(/^(?:\{[^}\s]+\}|[A-Za-z0-9_.:/>-]{1,28})/);
    if (tail) end = dollarIndex + 1 + tail[0].length;
    return { start, end };
  }

  return { start, end };
}

function findGuardedNonMathHintsInLine(
  line,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  const hints = [];
  const protectedRanges = findProtectedInlineRangesInLine(
    line.text,
    line.from,
    customPatterns,
    presets,
  );
  let lastEnd = -1;
  for (let idx = 0; idx < line.text.length; idx += 1) {
    if (line.text[idx] !== '$') continue;
    if (isEscaped(line.text, idx)) continue;
    const globalPos = line.from + idx;
    if (protectedRanges.some((r) => globalPos >= r.from && globalPos < r.to)) continue;
    const reason = classifyNonMathDollarReason(line.text, idx, customPatterns, presets);
    const { start, end } = findDollarHintSpanInLine(line.text, idx, reason, customPatterns, presets);
    const from = Math.max(line.from + start, lastEnd);
    const to = Math.max(from + 1, line.from + end);
    if (to > from && to <= line.to) {
      hints.push({ from, to, reason });
      lastEnd = to;
    }
  }
  return hints;
}

function findGuardedNonMathHints(
  doc,
  blockRanges,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
  precomputedTableLines = null,
) {
  const tableLines = precomputedTableLines || findTableLineNumbers(doc);
  const hints = [];
  const totalLines = doc.lines;
  let lineNo = 1;

  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let blockIdx = 0;

  while (lineNo <= totalLines) {
    const line = doc.line(lineNo);
    const trimmed = stripBlockquotePrefix(line.text).content.trim();

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        lineNo += 1;
        continue;
      }
    }

    if (!inFence && !tableLines.has(lineNo) && line.text.includes('$')) {
      while (blockIdx < blockRanges.length && blockRanges[blockIdx].to < line.from) {
        blockIdx += 1;
      }
      const insideBlock =
        blockIdx < blockRanges.length && blockRanges[blockIdx].from <= line.to;
      if (!insideBlock) {
        for (const h of findGuardedNonMathHintsInLine(line, customPatterns, presets)) {
          hints.push(h);
        }
      }
    }

    lineNo += 1;
  }

  return hints;
}

function findGuardedNonMathHintAtPosition(
  doc,
  pos,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  if (typeof pos !== 'number' || pos < 0 || pos > doc.length) return null;
  const targetLine = doc.lineAt(pos);
  if (!targetLine || !targetLine.text.includes('$')) return null;

  const totalLines = doc.lines;
  let lineNo = 1;
  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        if (targetLine.number <= j) return null;
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  while (lineNo <= targetLine.number) {
    const trimmed = stripBlockquotePrefix(doc.line(lineNo).text).content.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        if (lineNo === targetLine.number) return null;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        if (lineNo === targetLine.number) return null;
        lineNo += 1;
        continue;
      }
    }
    lineNo += 1;
  }
  if (inFence) return null;

  const tableLines = findTableLineNumbers(doc);
  if (tableLines.has(targetLine.number)) return null;

  const blocks = findDisplayMathBlocks(doc);
  if (blocks.some((b) => targetLine.from <= b.to && targetLine.to >= b.from)) {
    return null;
  }

  const lineHints = findGuardedNonMathHintsInLine(targetLine, customPatterns, presets);
  for (const hint of lineHints) {
    if (pos >= hint.from && pos <= hint.to) {
      return hint;
    }
  }
  return null;
}

function findMathAtPosition(doc, pos, options = {}) {
  if (typeof pos !== 'number' || pos < 0 || pos > doc.length) return null;
  const {
    allowBlock = true,
    allowInline = true,
    useSmartFilter = true,
    customPatterns = [],
    presets = DEFAULT_PATTERN_PRESETS,
  } = options;

  if (allowBlock) {
    const blocks = findDisplayMathBlocks(doc);
    for (const block of blocks) {
      if (pos >= block.from && pos <= block.to) {
        return block;
      }
    }
    const line = doc.lineAt(pos);
    const inlineDisplays = findInlineDisplayMathInLine(line.text, line.from);
    for (const item of inlineDisplays) {
      if (pos >= item.from && pos <= item.to) {
        return item;
      }
    }
  }

  if (allowInline) {
    const line = doc.lineAt(pos);
    const inlineMatches = findInlineMathInLine(line.text, line.from, useSmartFilter, customPatterns, presets);
    for (const item of inlineMatches) {
      if (pos >= item.from && pos <= item.to) {
        return item;
      }
    }
  }

  return null;
}

function buildTextLineDoc(fullText) {
  const lineList = [];
  let offset = 0;
  let number = 1;

  while (offset <= fullText.length) {
    const nlIndex = fullText.indexOf('\n', offset);
    if (nlIndex === -1) {
      const raw = fullText.slice(offset);
      const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      lineList.push({ number, from: offset, to: offset + text.length, text });
      break;
    }
    const hasCr = nlIndex > offset && fullText[nlIndex - 1] === '\r';
    const lineEnd = hasCr ? nlIndex - 1 : nlIndex;
    lineList.push({
      number,
      from: offset,
      to: lineEnd,
      text: fullText.slice(offset, lineEnd),
    });
    offset = nlIndex + 1;
    number += 1;
  }

  return {
    length: fullText.length,
    lines: lineList.length,
    line(n) {
      return lineList[n - 1];
    },
    lineAt(pos) {
      for (const l of lineList) {
        if (pos >= l.from && pos <= l.to) return l;
      }
      return lineList[lineList.length - 1];
    },
  };
}

function findProtectedInlineRangesInLine(
  lineText,
  lineFrom,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  const ranges = [];
  let i = 0;

  // 1. Protect inline code spans (`...`).
  while (i < lineText.length) {
    if (lineText[i] === '`' && !isEscaped(lineText, i)) {
      let ticks = 1;
      while (i + ticks < lineText.length && lineText[i + ticks] === '`') ticks += 1;
      const closeIndex = lineText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        ranges.push({ from: lineFrom + i, to: lineFrom + closeIndex + ticks, type: 'code' });
        i = closeIndex + ticks;
        continue;
      }
    }
    i += 1;
  }

  // 2. Protect inline $$...$$ spans (e.g. inside table cells or paragraphs).
  i = 0;
  while (i < lineText.length - 1) {
    const globalPos = lineFrom + i;
    if (ranges.some((r) => globalPos >= r.from && globalPos < r.to)) {
      i += 1;
      continue;
    }
    if (lineText[i] === '$' && lineText[i + 1] === '$' && !isEscaped(lineText, i)) {
      let j = i + 2;
      let foundClose = -1;
      while (j < lineText.length - 1) {
        if (lineText[j] === '$' && lineText[j + 1] === '$' && !isEscaped(lineText, j)) {
          foundClose = j;
          break;
        }
        j += 1;
      }
      if (foundClose !== -1 && lineText.slice(i + 2, foundClose).trim().length > 0) {
        ranges.push({
          from: lineFrom + i,
          to: lineFrom + foundClose + 2,
          type: 'display-math',
          tex: lineText.slice(i + 2, foundClose).trim(),
        });
        i = foundClose + 2;
        continue;
      }
      i += 2;
      continue;
    }
    i += 1;
  }

  // 3. Protect valid inline $...$ math expressions.
  for (const m of findInlineMathInLine(lineText, lineFrom, true, customPatterns, presets)) {
    ranges.push({ from: m.from, to: m.to, type: 'inline-math', tex: m.tex });
  }

  return ranges;
}

function escapeNonMathDollarsInSelection(
  fullText,
  selFrom,
  selTo,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  if (typeof fullText !== 'string') return { text: '', count: 0 };
  const start = Math.max(0, Math.min(selFrom, fullText.length));
  const end = Math.max(start, Math.min(selTo, fullText.length));
  const selected = fullText.slice(start, end);
  if (start >= end || !selected.includes('$')) {
    return { text: selected, count: 0 };
  }

  const doc = buildTextLineDoc(fullText);
  const displayBlocks = findDisplayMathBlocks(doc);
  const positionsToEscape = [];

  let frontmatterEndLine = 0;
  if (doc.lines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= doc.lines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        frontmatterEndLine = j;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let lineNo = 1; lineNo <= doc.lines; lineNo += 1) {
    const line = doc.line(lineNo);
    if (lineNo <= frontmatterEndLine) continue;

    const { content } = stripBlockquotePrefix(line.text);
    const trimmed = content.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }

    if (inFence) continue;
    if (line.to <= start) continue;
    if (line.from >= end) break;
    if (!line.text.includes('$')) continue;

    const protectedRanges = findProtectedInlineRangesInLine(line.text, line.from, customPatterns, presets);
    for (const block of displayBlocks) {
      if (block.from <= line.to && block.to >= line.from) {
        protectedRanges.push({ from: block.from, to: block.to, type: 'display-math' });
      }
    }

    const scanStart = Math.max(0, start - line.from);
    const scanEnd = Math.min(line.text.length, end - line.from);

    for (let idx = scanStart; idx < scanEnd; idx += 1) {
      if (line.text[idx] !== '$') continue;
      if (isEscaped(line.text, idx)) continue;

      const globalPos = line.from + idx;
      const isProtected = protectedRanges.some(
        (r) => globalPos >= r.from && globalPos < r.to,
      );
      if (isProtected) continue;

      positionsToEscape.push(globalPos);
    }
  }

  if (positionsToEscape.length === 0) {
    return { text: selected, count: 0 };
  }

  let result = '';
  let cursor = start;
  for (const pos of positionsToEscape) {
    result += fullText.slice(cursor, pos) + '\\$';
    cursor = pos + 1;
  }
  result += fullText.slice(cursor, end);

  return { text: result, count: positionsToEscape.length };
}

function extractContextTokenAroundDollar(lineText, dollarIndex) {
  let start = dollarIndex;
  while (start > 0 && !/\s/.test(lineText[start - 1]) && lineText[start - 1] !== '|') {
    start -= 1;
  }
  let end = dollarIndex + 1;
  while (end < lineText.length && !/\s/.test(lineText[end]) && lineText[end] !== '|') {
    end += 1;
  }
  const token = lineText.slice(start, end).trim();
  return token || '$';
}

function inspectNoteDollars(fullText, customPatterns = [], presets = DEFAULT_PATTERN_PRESETS) {
  if (typeof fullText !== 'string' || !fullText.includes('$')) {
    return {
      total: 0,
      nonMathCount: 0,
      inlineMathCount: 0,
      displayMathCount: 0,
      items: [],
    };
  }

  const doc = buildTextLineDoc(fullText);
  const displayBlocks = findDisplayMathBlocks(doc);
  const tableLines = findTableLineNumbers(doc);
  const items = [];
  let nextId = 1;

  let frontmatterEndLine = 0;
  if (doc.lines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= doc.lines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        frontmatterEndLine = j;
        break;
      }
    }
  }

  // Record block display math items first (keyed by line so we can keep document order).
  const displayBlockByStartLine = new Map();
  for (const block of displayBlocks) {
    const startLine = doc.lineAt(block.from);
    const list = displayBlockByStartLine.get(startLine.number) || [];
    list.push(block);
    displayBlockByStartLine.set(startLine.number, list);
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let lineNo = 1; lineNo <= doc.lines; lineNo += 1) {
    const line = doc.line(lineNo);
    if (lineNo <= frontmatterEndLine) continue;

    const { content } = stripBlockquotePrefix(line.text);
    const trimmed = content.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }
    if (inFence) continue;

    // Emit any display math blocks starting on this line.
    const startingBlocks = displayBlockByStartLine.get(lineNo);
    if (startingBlocks) {
      for (const block of startingBlocks) {
        const compactTex = block.tex.replace(/\s+/g, ' ').trim();
        const snippet = `$$${compactTex.length > 60 ? `${compactTex.slice(0, 57)}...` : compactTex}$$`;
        items.push({
          id: nextId++,
          kind: 'display-math',
          lineNumber: lineNo,
          column: Math.max(1, block.from - line.from + 1),
          from: block.from,
          to: block.to,
          escapePos: null,
          escapable: false,
          inTable: false,
          reason: 'display-math',
          snippet,
          lineText: line.text,
          dollarOffsetInLine: -1,
        });
      }
    }

    if (!line.text.includes('$')) continue;

    // Skip lines wholly inside a block display math range.
    const overlappingBlocks = displayBlocks.filter(
      (b) => b.from <= line.to && b.to >= line.from,
    );

    const protectedRanges = findProtectedInlineRangesInLine(line.text, line.from, customPatterns, presets);
    const allProtected = [
      ...protectedRanges,
      ...overlappingBlocks.map((b) => ({ from: b.from, to: b.to, type: 'block-math' })),
    ];

    const lineItems = [];
    const inTable = tableLines.has(lineNo);

    // Inline display-math ($$...$$ inside a line/table) and inline $...$ matches.
    for (const r of protectedRanges) {
      if (r.type === 'inline-math' || r.type === 'display-math') {
        const col = r.from - line.from + 1;
        const raw = fullText.slice(r.from, r.to);
        lineItems.push({
          id: 0,
          kind: r.type,
          lineNumber: lineNo,
          column: col,
          from: r.from,
          to: r.to,
          escapePos: null,
          escapable: false,
          inTable,
          reason: r.type,
          snippet: raw.length > 64 ? `${raw.slice(0, 61)}...` : raw,
          lineText: line.text,
          dollarOffsetInLine: r.from - line.from,
        });
      }
    }

    // Unescaped non-math $ positions on this line.
    for (let idx = 0; idx < line.text.length; idx += 1) {
      if (line.text[idx] !== '$') continue;
      if (isEscaped(line.text, idx)) continue;
      const globalPos = line.from + idx;
      if (allProtected.some((r) => globalPos >= r.from && globalPos < r.to)) continue;

      const reason = classifyNonMathDollarReason(line.text, idx, customPatterns, presets);
      const snippet = extractContextTokenAroundDollar(line.text, idx);
      lineItems.push({
        id: 0,
        kind: 'non-math',
        lineNumber: lineNo,
        column: idx + 1,
        from: globalPos,
        to: globalPos + 1,
        escapePos: globalPos,
        escapable: true,
        inTable,
        reason,
        snippet,
        lineText: line.text,
        dollarOffsetInLine: idx,
      });
    }

    lineItems.sort((a, b) => a.from - b.from);
    for (const entry of lineItems) {
      entry.id = nextId++;
      items.push(entry);
    }
  }

  let nonMathCount = 0;
  let inlineMathCount = 0;
  let displayMathCount = 0;
  for (const item of items) {
    if (item.kind === 'non-math') nonMathCount += 1;
    else if (item.kind === 'inline-math') inlineMathCount += 1;
    else if (item.kind === 'display-math') displayMathCount += 1;
  }

  return {
    total: items.length,
    nonMathCount,
    inlineMathCount,
    displayMathCount,
    items,
  };
}

function applyEscapePositions(fullText, positions) {
  if (typeof fullText !== 'string' || !Array.isArray(positions) || positions.length === 0) {
    return { rangeFrom: 0, rangeTo: 0, replacement: '', text: fullText || '', count: 0 };
  }

  const valid = [...new Set(positions)]
    .filter(
      (pos) =>
        Number.isInteger(pos) &&
        pos >= 0 &&
        pos < fullText.length &&
        fullText[pos] === '$' &&
        !isEscaped(fullText, pos),
    )
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return { rangeFrom: 0, rangeTo: 0, replacement: '', text: fullText, count: 0 };
  }

  const rangeFrom = valid[0];
  const rangeTo = valid[valid.length - 1] + 1;

  let replacement = '';
  let cursor = rangeFrom;
  for (const pos of valid) {
    replacement += fullText.slice(cursor, pos) + '\\$';
    cursor = pos + 1;
  }
  replacement += fullText.slice(cursor, rangeTo);

  const text = fullText.slice(0, rangeFrom) + replacement + fullText.slice(rangeTo);
  return {
    rangeFrom,
    rangeTo,
    replacement,
    text,
    count: valid.length,
  };
}

const COMMON_MATH_IDENTIFIERS = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'sinh', 'cosh', 'tanh',
  'arcsin', 'arccos', 'arctan', 'log', 'ln', 'exp', 'lim', 'max', 'min',
  'sup', 'inf', 'det', 'dim', 'gcd', 'mod', 'arg', 'deg', 'hom', 'ker',
  'Pr', 'sqrt', 'frac', 'sum', 'int', 'prod', 'alpha', 'beta', 'gamma',
  'delta', 'epsilon', 'theta', 'lambda', 'mu', 'pi', 'rho', 'sigma',
  'tau', 'phi', 'psi', 'omega', 'infty', 'dx', 'dy', 'dt',
]);

function extractCustomPrefixCandidate(tex, existingPatterns = []) {
  if (typeof tex !== 'string') return null;
  const trimmed = tex.trim();
  if (!trimmed || trimmed.startsWith('\\')) return null;

  let candidate = null;
  if (/^\.[A-Za-z_]/.test(trimmed)) {
    candidate = '$.';
  } else {
    const idMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]{1,24})(?=$|[^A-Za-z0-9_^])/);
    if (idMatch) {
      const word = idMatch[1];
      if (!COMMON_MATH_IDENTIFIERS.has(word) && !COMMON_MATH_IDENTIFIERS.has(word.toLowerCase())) {
        candidate = `$${word}`;
      }
    }
  }

  if (!candidate) return null;
  const normalized = parseCustomIgnorePatterns([candidate])[0] || null;
  if (!normalized) return null;
  if (Array.isArray(existingPatterns) && existingPatterns.includes(normalized)) return null;
  return normalized;
}

function detectLatexSyntaxError(tex, renderedEl = null) {
  // 1. Inspect MathJax rendered DOM for explicit parse errors.
  if (renderedEl && typeof renderedEl.querySelector === 'function') {
    const dataErrEl =
      renderedEl.getAttribute?.('data-mjx-error')
        ? renderedEl
        : renderedEl.querySelector('[data-mjx-error]');
    if (dataErrEl) {
      const msg = dataErrEl.getAttribute('data-mjx-error')?.trim();
      if (msg) return { code: 'mathjax', detail: msg };
    }

    const merrorEl = renderedEl.querySelector('mjx-merror, .mjx-error, merror');
    if (merrorEl) {
      const msg = merrorEl.textContent?.trim();
      return { code: 'mathjax', detail: msg || 'MathJax parse error' };
    }
  }

  if (typeof tex !== 'string') return null;
  const trimmed = tex.trim();
  if (!trimmed) return null;

  // 2. Lightweight static syntax checks (respecting escaped characters and \\ linebreaks).
  let braceDepth = 0;
  let leftCount = 0;
  let rightCount = 0;
  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === '\\') {
      if (i + 1 >= trimmed.length) {
        return { code: 'trailing-backslash', detail: null };
      }
      const next = trimmed[i + 1];
      if (next === '\\' || next === '{' || next === '}') {
        i += 2;
        continue;
      }
      const cmdMatch = trimmed.slice(i + 1).match(/^[A-Za-z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        if (cmd === 'left') leftCount += 1;
        else if (cmd === 'right') rightCount += 1;
        i += 1 + cmd.length;
        continue;
      }
      i += 2;
      continue;
    }

    if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth < 0) {
        return { code: 'extra-brace', detail: null };
      }
    }
    i += 1;
  }

  if (braceDepth > 0) {
    return { code: 'unclosed-brace', detail: null };
  }
  if (leftCount !== rightCount) {
    return { code: 'left-right-mismatch', detail: null };
  }

  return null;
}

function parseRawMathString(rawText) {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
    const tex = trimmed.slice(2, -2).trim();
    if (!tex || isLikelyNonMathContent(tex)) return null;
    return { tex, display: true };
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length > 2) {
    const tex = trimmed.slice(1, -1).trim();
    if (!tex || isLikelyNonMathContent(tex)) return null;
    return { tex, display: false };
  }
  return null;
}

// --- Markdown table helpers for Live Preview table widgets ---

function splitMarkdownTableRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !isEscaped(text, text.length - 1)) {
    text = text.slice(0, -1);
  }

  const cells = [];
  let current = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === '`' && !isEscaped(text, i)) {
      let ticks = 1;
      while (i + ticks < text.length && text[i + ticks] === '`') ticks += 1;
      const closeIndex = text.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        current += text.slice(i, closeIndex + ticks);
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '|' && !isEscaped(text, i)) {
      cells.push(current.trim().replace(/\\\|/g, '|'));
      current = '';
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  cells.push(current.trim().replace(/\\\|/g, '|'));
  return cells;
}

function extractMathSpanDetailsFromCell(
  cellText,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  if (typeof cellText !== 'string' || !cellText.includes('$')) return [];
  const p = normalizePatternPresets(presets);
  const effectivePatterns = getEffectiveCustomPatterns(customPatterns, p);

  const spans = [];
  let i = 0;

  while (i < cellText.length) {
    const ch = cellText[i];

    if (ch === '`' && !isEscaped(cellText, i)) {
      let ticks = 1;
      while (i + ticks < cellText.length && cellText[i + ticks] === '`') ticks += 1;
      const closeIndex = cellText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '$' && !isEscaped(cellText, i)) {
      if (cellText[i + 1] === '$') {
        let j = i + 2;
        let foundClose = -1;
        while (j < cellText.length - 1) {
          if (cellText[j] === '$' && cellText[j + 1] === '$' && !isEscaped(cellText, j)) {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose !== -1 && foundClose > i + 2) {
          const raw = cellText.slice(i, foundClose + 2);
          spans.push({ raw, tex: cellText.slice(i + 2, foundClose), display: true, isFalsePositive: false });
          i = foundClose + 2;
          continue;
        }
        i += 2;
        continue;
      }

      const nextChar = cellText[i + 1];
      if (nextChar && !/\s/.test(nextChar)) {
        let j = i + 1;
        let foundClose = -1;
        while (j < cellText.length) {
          if (
            cellText[j] === '$' &&
            !isEscaped(cellText, j) &&
            cellText[j - 1] &&
            !/\s/.test(cellText[j - 1])
          ) {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose !== -1 && foundClose > i + 1) {
          const raw = cellText.slice(i, foundClose + 1);
          const tex = cellText.slice(i + 1, foundClose);
          const isFalsePositive =
            (p.localization && isFormatSpecifierDollar(cellText, i)) ||
            (p.localization && isFormatSpecifierDollar(cellText, foundClose)) ||
            (p.currency && isPrefixedCurrencyDollar(cellText, i)) ||
            (p.currency && isPrefixedCurrencyDollar(cellText, foundClose)) ||
            isShellVariableDollar(cellText, i, p) ||
            (p.currency && isCurrencyAmountStart(cellText, i)) ||
            isCustomIgnoredDollar(cellText, i, effectivePatterns) ||
            isCustomIgnoredDollar(cellText, foundClose, effectivePatterns) ||
            isLikelyNonMathContent(tex);
          spans.push({ raw, tex, display: false, isFalsePositive });
          i = foundClose + 1;
          continue;
        }
      }
    }

    i += 1;
  }

  return spans;
}

function extractMathSpansFromCell(
  cellText,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  return extractMathSpanDetailsFromCell(cellText, customPatterns, presets).map((item) => item.raw);
}

function findMarkdownTableNearLine(doc, approxLineNumber) {
  const totalLines = doc.lines;
  const candidates = [approxLineNumber, approxLineNumber + 1, approxLineNumber - 1];
  let anchorLine = -1;

  for (const lineNo of candidates) {
    if (lineNo < 1 || lineNo > totalLines) continue;
    if (isTableCandidateLine(doc.line(lineNo).text)) {
      anchorLine = lineNo;
      break;
    }
  }

  if (anchorLine === -1) return null;

  let startLine = anchorLine;
  while (startLine > 1 && isTableCandidateLine(doc.line(startLine - 1).text)) {
    startLine -= 1;
  }

  let endLine = anchorLine;
  while (endLine < totalLines && isTableCandidateLine(doc.line(endLine + 1).text)) {
    endLine += 1;
  }

  if (endLine - startLine < 1) return null;

  let delimiterLine = -1;
  for (let lineNo = startLine + 1; lineNo <= endLine; lineNo += 1) {
    if (isTableDelimiterLine(doc.line(lineNo).text)) {
      delimiterLine = lineNo;
      break;
    }
  }

  if (delimiterLine === -1) return null;

  const headerRow = splitMarkdownTableRow(doc.line(delimiterLine - 1).text);
  const bodyRows = [];
  for (let lineNo = delimiterLine + 1; lineNo <= endLine; lineNo += 1) {
    bodyRows.push(splitMarkdownTableRow(doc.line(lineNo).text));
  }

  return [headerRow, ...bodyRows];
}

function extractMathFallback(mathEl) {
  try {
    const doc = window.MathJax?.startup?.document;
    if (doc && typeof doc.getMathItemsWithin === 'function') {
      const items = doc.getMathItemsWithin(mathEl);
      if (Array.isArray(items) && items.length > 0 && typeof items[0]?.math === 'string') {
        const delim = items[0].display || mathEl.classList.contains('math-block') ? '$$' : '$';
        return `${delim}${items[0].math}${delim}`;
      }
    }
  } catch (_error) {
    // Ignore MathJax internal lookup failures.
  }

  const dataLatex = mathEl.getAttribute('data-latex');
  if (typeof dataLatex === 'string' && dataLatex.length > 0) {
    const delim = mathEl.classList.contains('math-block') ? '$$' : '$';
    return `${delim}${dataLatex}${delim}`;
  }

  const texAnnotation = mathEl.querySelector?.('annotation[encoding="application/x-tex"]');
  const annotatedTex = texAnnotation?.textContent?.trim();
  if (annotatedTex) {
    const delim = mathEl.classList.contains('math-block') ? '$$' : '$';
    return `${delim}${annotatedTex}${delim}`;
  }

  return null;
}

function findCalloutMathNearLine(
  doc,
  approxLineNumber,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
) {
  if (!doc || typeof doc.lines !== 'number' || doc.lines < 1) return null;
  const totalLines = doc.lines;
  const candidates = [approxLineNumber, approxLineNumber + 1, approxLineNumber - 1];
  let anchorLine = -1;

  for (const lineNo of candidates) {
    if (lineNo < 1 || lineNo > totalLines) continue;
    if (stripBlockquotePrefix(doc.line(lineNo).text).quoteDepth > 0) {
      anchorLine = lineNo;
      break;
    }
  }

  if (anchorLine === -1) return null;

  let startLine = anchorLine;
  while (startLine > 1 && stripBlockquotePrefix(doc.line(startLine - 1).text).quoteDepth > 0) {
    startLine -= 1;
  }

  let endLine = anchorLine;
  while (endLine < totalLines && stripBlockquotePrefix(doc.line(endLine + 1).text).quoteDepth > 0) {
    endLine += 1;
  }

  const sliceLines = [];
  for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
    sliceLines.push(doc.line(lineNo).text);
  }
  const subDoc = buildTextLineDoc(sliceLines.join('\n'));
  const displayBlocks = findDisplayMathBlocks(subDoc);
  const blocksByStartLine = new Map();
  for (const b of displayBlocks) {
    const list = blocksByStartLine.get(b.lineNumber) || [];
    list.push(b);
    blocksByStartLine.set(b.lineNumber, list);
  }

  const blocks = [];
  const inlines = [];
  const inlineDetails = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let blockIdx = 0;

  for (let lineNo = 1; lineNo <= subDoc.lines; lineNo += 1) {
    const line = subDoc.line(lineNo);
    const { content } = stripBlockquotePrefix(line.text);
    const trimmed = content.trim();

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }
    if (inFence) continue;

    const startingBlocks = blocksByStartLine.get(lineNo);
    if (startingBlocks) {
      for (const b of startingBlocks) {
        blocks.push(b.isMultiline ? `$$\n${b.tex}\n$$` : `$$${b.tex}$$`);
      }
    }

    if (isTableCandidateLine(content) || isTableDelimiterLine(trimmed)) continue;

    while (blockIdx < displayBlocks.length && displayBlocks[blockIdx].to < line.from) {
      blockIdx += 1;
    }
    const insideBlock =
      blockIdx < displayBlocks.length && displayBlocks[blockIdx].from <= line.to;
    if (insideBlock) continue;

    const spans = extractMathSpanDetailsFromCell(content, customPatterns, presets);
    for (const span of spans) {
      if (span.display) {
        blocks.push(span.raw);
      } else {
        inlines.push(span.raw);
        inlineDetails.push(span);
      }
    }
  }

  return { blocks, inlines, inlineDetails };
}

module.exports = {
  countPrecedingBackslashes,
  isEscaped,
  isFormatSpecifierDollar,
  isPhpPerlVariableDollar,
  isShellVariableDollar,
  isPrefixedCurrencyDollar,
  isCustomIgnoredDollar,
  isCurrencyAmountStart,
  isLikelyNonMathContent,
  classifyNonMathDollarReason,
  findInlineMathInLine,
  stripBlockquotePrefix,
  findDisplayMathBlocks,
  isTableDelimiterLine,
  isTableCandidateLine,
  isStreamTableLine,
  findTableLineNumbers,
  findNonTableInlineMath,
  findInlineDisplayMathInLine,
  findInlineDisplayMath,
  findGuardedNonMathHints,
  findGuardedNonMathHintAtPosition,
  findMathAtPosition,
  buildTextLineDoc,
  findProtectedInlineRangesInLine,
  escapeNonMathDollarsInSelection,
  inspectNoteDollars,
  applyEscapePositions,
  extractCustomPrefixCandidate,
  detectLatexSyntaxError,
  parseRawMathString,
  splitMarkdownTableRow,
  extractMathSpanDetailsFromCell,
  extractMathSpansFromCell,
  findMarkdownTableNearLine,
  findCalloutMathNearLine,
  extractMathFallback,
};

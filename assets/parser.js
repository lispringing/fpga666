/* ==========================================================================
   RVBench 日志解析核心
   支持三种输入：
     1. run_*.log      —— xsim 原始仿真日志（含 *** DONE / ### TIMEOUT 行）
     2. summary.csv    —— 跑分器自动追加的汇总表
     3. 控制台粘贴文本  —— 跑分器最后打印的「CPU 跑分结果」区块
   导出：window.RVBench / module.exports（便于 node 下做回归测试）
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RVBench = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** 官方题库的指令测试条数（参考实现全过 = 37） */
  const PASS_TOTAL = 37;

  function toU32(hex) {
    if (hex === null || hex === undefined || hex === '') return null;
    const v = parseInt(String(hex).replace(/^0x/i, ''), 16);
    return Number.isFinite(v) ? v >>> 0 : null;
  }

  /** 数码管是 BCD：低 4 位是第 1 个数字。d > 9 视为非法编码 */
  function bcdValue(value, digits) {
    if (value === null || value === undefined) return null;
    let total = 0;
    let mul = 1;
    for (let i = 0; i < digits; i++) {
      const d = (value >>> (i * 4)) & 0xf;
      if (d > 9) return null;
      total += d * mul;
      mul *= 10;
    }
    return total;
  }

  function hex8(v) {
    if (v === null || v === undefined) return '—';
    return '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
  }

  /** 由「数码管 8 位十六进制」拆出 8 个数字位，用于位域可视化 */
  function segDigits(seg) {
    if (seg === null || seg === undefined) return [];
    const s = (seg >>> 0).toString(16).toUpperCase().padStart(8, '0');
    return s.split('');
  }

  /** 统一收口：把原始字段算成可展示的结论 */
  function finalize(result) {
    // 数码管 32 位里：高字节（左 2 位）= 通过条数，低 24 位（右 6 位）= 毫秒
    const pass = result.seg === null || result.seg === undefined
      ? null
      : bcdValue((result.seg >>> 24) & 0xff, 2);
    const ms = result.seg === null || result.seg === undefined
      ? null
      : bcdValue(result.seg & 0xffffff, 6);
    result.passCount = result.passCount === undefined || result.passCount === null ? pass : result.passCount;
    result.ms = result.ms === undefined || result.ms === null ? ms : result.ms;

    // 交叉校验：周期数 ÷ 声明频率 应等于程序自测的毫秒数
    result.expectedMs = null;
    result.deltaPct = null;
    if (result.cycles && result.mhz) {
      const exp = result.cycles / (result.mhz * 1000);
      result.expectedMs = exp;
      if (typeof result.ms === 'number' && result.ms > 0) {
        result.deltaPct = Math.abs(exp - result.ms) / result.ms * 100;
      }
    }

    // 判据：LED 非 0 且数码管有通过条数
    result.ledOk = typeof result.led === 'number' && result.led !== 0;
    result.allPassed = typeof result.passCount === 'number' && result.passCount >= PASS_TOTAL;
    result.verdict = result.status === 'DONE'
      ? (result.ledOk ? 'PASS' : 'SUSPECT')
      : (result.status === 'TIMEOUT' ? 'TIMEOUT' : 'NO-RESULT');
    result.digits = segDigits(result.seg);
    return result;
  }

  function blank(name, source) {
    return {
      name: name || '未命名',
      source: source || 'log',
      status: 'NO-RESULT',
      led: null,
      seg: null,
      cycles: null,
      passCount: null,
      ms: null,
      mhz: null,
      maxCyc: null,
      cpu: null,
      time: null,
      notes: []
    };
  }

  /**
   * 解析单份文本（自动判定 log / csv / 控制台输出）
   * @returns {Array} 结果数组（csv 可能含多行）
   */
  function parseText(text, name) {
    if (!text || typeof text !== 'string') return [];
    const trimmed = text.replace(/^\uFEFF/, '').trim();
    if (!trimmed) return [];

    // ---- summary.csv ----
    if (/^"?Time"?\s*,\s*"?Irom"?/i.test(trimmed) || (/CpuDir|PassCount/i.test(trimmed.split(/\r?\n/)[0] || ''))) {
      const rows = parseCsv(trimmed);
      if (rows.length) return rows;
    }

    return [parseOne(trimmed, name)];
  }

  /** 单个文件 / 单段粘贴文本 */
  function parseOne(text, name) {
    const r = blank(name ? shortName(name) : '粘贴的文本', 'log');
    const lines = text.split(/\r?\n/);

    // 仿真头：=== SIM START  clk_mhz=50  max_cyc=60000000 ===
    let m = text.match(/SIM START\s+clk_mhz=(\d+)\s+max_cyc=(\d+)/i);
    if (m) {
      r.mhz = Number(m[1]);
      r.maxCyc = Number(m[2]);
    }

    // 结果行（xsim 原始日志，最权威）
    m = text.match(/\*\*\*\s+DONE\s+led=([0-9a-f]+)\s+seg=([0-9a-f]+)\s+cycles=(\d+)/i);
    if (m) {
      r.status = 'DONE';
      r.led = toU32(m[1]);
      r.seg = toU32(m[2]);
      r.cycles = Number(m[3]);
    } else {
      m = text.match(/###\s+TIMEOUT\s+cycles=(\d+)\s+led=([0-9a-f]+)\s+seg=([0-9a-f]+)/i);
      if (m) {
        r.status = 'TIMEOUT';
        r.cycles = Number(m[1]);
        r.led = toU32(m[2]);
        r.seg = toU32(m[3]);
      }
    }

    // 控制台「CPU 跑分结果」区块（粘贴场景）
    if (r.status === 'NO-RESULT' || r.seg === null) {
      const statusLine = text.match(/状态\s*[:：]\s*(\S+)/);
      if (statusLine) {
        const s = statusLine[1];
        if (/正常结束/.test(s)) r.status = 'DONE';
        else if (/超时/.test(s)) r.status = 'TIMEOUT';
        else r.status = 'NO-RESULT';
      }
      const ledM = text.match(/LED\s*[:：]\s*(?:0x)?([0-9a-fA-F]{1,8})/);
      if (ledM) r.led = toU32(ledM[1]);
      const segM = text.match(/数码管\s*[:：]\s*(?:0x)?([0-9a-fA-F]{1,8})/);
      if (segM) r.seg = toU32(segM[1]);
      const cycM = text.match(/周期数\s*[:：]\s*([\d,]+)/);
      if (cycM) r.cycles = Number(cycM[1].replace(/,/g, ''));
      const passM = text.match(/通过条数\s*[:：]\s*(\d+)/);
      if (passM) r.passCount = Number(passM[1]);
      const msM = text.match(/用时\s*[:：]\s*(\d+)\s*ms/);
      if (msM) r.ms = Number(msM[1]);
      const mhzM = text.match(/仿真频率\s*[:：]\s*(\d+)\s*MHz/i) || text.match(/频率\s*=\s*(\d+)\s*MHz/i);
      if (mhzM && r.mhz === null) r.mhz = Number(mhzM[1]);
      const maxM = text.match(/拍数上限\s*=\s*([\d,]+)/);
      if (maxM && r.maxCyc === null) r.maxCyc = Number(maxM[1].replace(/,/g, ''));
    }

    // 从日志里补频率
    if (r.mhz === null) {
      const alt = text.match(/频率\s*=\s*(\d+)\s*MHz/i);
      if (alt) r.mhz = Number(alt[1]);
    }

    // 中途崩溃排查线索：最后一条 PC
    const pcs = text.match(/pc=([0-9a-f]{8})/gi);
    if (pcs && pcs.length) r.lastPc = '0x' + pcs[pcs.length - 1].replace(/pc=/i, '');

    if (r.status === 'NO-RESULT') {
      if (/xelab|ERROR:|Fatal/i.test(text)) r.notes.push('日志里出现编译/细化报错，可能根本没跑到仿真阶段。');
      else r.notes.push('没有匹配到 DONE / TIMEOUT 标记，日志可能被截断或仿真中途退出。');
    }
    if (r.status === 'TIMEOUT' && r.cycles && r.maxCyc && r.cycles >= r.maxCyc * 0.999) {
      r.notes.push('撞到了拍数上限，属于「跑飞」或程序太长，先缩小 MAX_CYC 复跑验证。');
    }

    // 时间戳（若文件名带 run_yyyymmdd_hhmmss）
    const ts = (name || '').match(/run_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/);
    if (ts) r.time = `${ts[1]}-${ts[2]}-${ts[3]} ${ts[4]}:${ts[5]}:${ts[6]}`;

    return finalize(r);
  }

  function shortName(p) {
    return String(p).split(/[\\/]/).pop();
  }

  /**
   * 智能解码：Vivado / PowerShell 5.1 的日志有 UTF-16LE、UTF-8-BOM、GBK 三种可能，
   * 直接按 UTF-8 读会把中文判据行读成乱码。先看 BOM，再看替换字符比例，最后退回 GBK。
   * @param {ArrayBuffer|Uint8Array} buf
   */
  function decodeBuffer(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(u8.subarray(2));
    }
    if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(u8.subarray(2));
    }
    const text = new TextDecoder('utf-8').decode(u8).replace(/^\uFEFF/, '');
    const bad = (text.match(/\uFFFD/g) || []).length;
    if (bad > 3 && bad / Math.max(1, text.length) > 0.002) {
      try {
        return new TextDecoder('gbk').decode(u8);
      } catch (e) {
        /* 浏览器不支持 gbk 时保持 UTF-8 结果 */
      }
    }
    return text;
  }

  /** 极简 CSV 解析（支持双引号转义），返回结果数组 */
  function parseCsv(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length);
    if (lines.length < 2) return [];
    const head = splitCsvLine(lines[0]).map((h) => h.replace(/^\uFEFF/, '').trim());
    const out = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const o = {};
      head.forEach((h, j) => (o[h] = (cells[j] || '').trim()));
      if (!o.CpuDir && !o.Status && !o.Cycles) continue;
      const dir = o.CpuDir || '';
      const r = blank(dir.split(/[\\/]/).filter(Boolean).pop() || 'summary.csv', 'csv');
      r.cpu = dir;
      r.time = o.Time || null;
      r.mhz = o.Mhz ? Number(o.Mhz) : null;
      r.status = o.Status || 'NO-RESULT';
      r.cycles = o.Cycles ? Number(o.Cycles) : null;
      r.led = o.LED ? toU32(o.LED) : null;
      r.seg = o.SEG ? toU32(o.SEG) : null;
      r.passCount = o.PassCount === undefined || o.PassCount === '' ? null : Number(o.PassCount);
      r.ms = o.Ms === undefined || o.Ms === '' ? null : Number(o.Ms);
      out.push(finalize(r));
    }
    return out;
  }

  function splitCsvLine(line) {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }

  /** 成绩单纯文本（方便直接粘进群里 / 报告里） */
  function reportText(r) {
    const L = [];
    L.push('RVBench 成绩单');
    L.push('----------------------------------------');
    L.push('样本      : ' + (r.name || '—'));
    L.push('状态      : ' + statusCn(r.status) + '  (' + r.status + ')');
    L.push('仿真频率  : ' + (r.mhz ? r.mhz + ' MHz' : '—'));
    L.push('周期数    : ' + (r.cycles ? r.cycles.toLocaleString('en-US') : '—'));
    L.push('LED       : ' + hex8(r.led) + (r.ledOk ? '  (非 0，跑通)' : '  (为 0，未跑通)'));
    L.push('数码管    : ' + hex8(r.seg) +
      (r.passCount !== null ? '  →  ' + r.passCount + ' 条 / ' + (r.ms !== null ? r.ms + ' ms' : '— ms') : ''));
    if (r.expectedMs !== null) {
      L.push('交叉校验  : 周期数 ÷ 频率 = ' + r.expectedMs.toFixed(1) + ' ms' +
        (r.deltaPct !== null ? '，偏差 ' + r.deltaPct.toFixed(2) + '%' : ''));
    }
    L.push('结论      : ' + verdictCn(r));
    return L.join('\n');
  }

  function statusCn(s) {
    return s === 'DONE' ? '正常结束' : s === 'TIMEOUT' ? '超时' : '无结果';
  }

  function verdictCn(r) {
    if (r.status === 'TIMEOUT') return '未通过（仿真超时，疑似跑飞或程序过长）';
    if (r.status === 'NO-RESULT') return '无法判定（日志里没有结果标记）';
    if (r.ledOk && r.allPassed) return '通过：指令测试全过，计时正常';
    if (r.ledOk) return '跑通，但通过条数不足 ' + PASS_TOTAL + ' 条';
    return '结束但 LED 为 0，结果可疑（判据未满足）';
  }

  /** 多份结果 → CSV 文本 */
  function resultsCsv(list) {
    const head = ['样本', '时间', '状态', '频率MHz', '周期数', 'LED', '数码管', '通过条数', '用时ms', '推算ms', '偏差%'];
    const rows = list.map((r) => [
      r.name, r.time || '', r.status, r.mhz || '', r.cycles || '',
      r.led === null ? '' : hex8(r.led), r.seg === null ? '' : hex8(r.seg),
      r.passCount === null ? '' : r.passCount,
      r.ms === null ? '' : r.ms,
      r.expectedMs === null ? '' : r.expectedMs.toFixed(2),
      r.deltaPct === null ? '' : r.deltaPct.toFixed(2)
    ]);
    return [head].concat(rows).map((row) => row.map(csvCell).join(',')).join('\r\n');
  }

  function csvCell(v) {
    const s = String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  return {
    PASS_TOTAL,
    bcdValue,
    hex8,
    segDigits,
    decodeBuffer,
    parseText,
    parseCsv,
    parseOne,
    finalize,
    reportText,
    resultsCsv,
    verdictCn,
    statusCn
  };
});
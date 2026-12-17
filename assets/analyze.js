/* ==========================================================================
   RVBench 日志解析页逻辑
   依赖 assets/parser.js（window.RVBench）
   全部在浏览器本地计算：不上传、不落盘、刷新即丢
   ========================================================================== */
(function () {
  'use strict';

  var R = window.RVBench;
  var $ = function (sel) { return document.querySelector(sel); };

  var state = { results: [] };

  var SAMPLE_LOG = [
    '****** xsim v2023.2 (64-bit)',
    'Time resolution is 1 ps',
    'run -all',
    '=== SIM START  clk_mhz=50  max_cyc=60000000 ===',
    '[cyc 0] pc=80000000 inst=00108117 rst=0',
    '[cyc 1] pc=80000004 inst=03010113 rst=0',
    '[cyc 2] pc=80000008 inst=5a0000ef rst=0',
    '[cyc 3] pc=8000000c inst=534000ef rst=0',
    '[cyc 4] pc=80000010 inst=0000006f rst=0',
    '[cyc 1000000] HB led=00000000 seg=00000000 pc=800005a8',
    '[cyc 47000000] pc=80001370 led=00000000 seg=37000000',
    '[cyc 47000000] HB led=00000000 seg=37000000 pc=80001370',
    '*** DONE  led=01221c08  seg=37000940  cycles=47045887',
    '$finish called at time : 940917950 ns',
    'run: Time (s): cpu = 00:00:00 ; elapsed = 00:10:06',
    'exit'
  ].join('\r\n');

  var SAMPLE_CONSOLE = [
    '============================================================',
    ' CPU 跑分结果',
    '============================================================',
    ' 状态      : 正常结束（CPU 输出了结果）',
    ' 周期数    : 30,760,587',
    ' LED       : 0x01221C08',
    ' 数码管    : 0x37000615',
    ' 通过条数  : 37',
    ' 用时      : 615 ms  =  0.615 秒',
    ' 仿真频率  : 50 MHz',
    ' 仿真耗时  : 640.7 秒（电脑时间）',
    '============================================================'
  ].join('\n');

  // ---------------------------------------------------------------- 渲染
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function fmt(n) {
    if (n === null || n === undefined) return '—';
    return Number(n).toLocaleString('en-US');
  }

  function badgeOf(r) {
    if (r.verdict === 'PASS') return '<span class="badge pass">DONE · 通过</span>';
    if (r.verdict === 'SUSPECT') return '<span class="badge fail">DONE · 可疑</span>';
    if (r.verdict === 'TIMEOUT') return '<span class="badge fail">TIMEOUT</span>';
    return '<span class="badge none">NO-RESULT</span>';
  }

  function digitsView(seg) {
    var digits = R.segDigits(seg);
    if (!digits.length) return '';
    var html = '<div class="seg-view">';
    for (var i = 0; i < digits.length; i++) {
      var cls = i < 2 ? ' hi' : ' hi2';
      html += '<div class="d' + cls + '"><b>' + digits[i] + '</b><s>' + (i < 2 ? '条' : 'ms') + '</s></div>';
    }
    html += '</div>';
    html += '<div class="strip-label" style="margin-top:0"><span>左 2 位 = 通过条数</span><span>右 6 位 = 毫秒</span></div>';
    return html;
  }

  function kvRow(k, v) {
    return '<dt>' + k + '</dt><dd>' + v + '</dd>';
  }

  function verdictNote(r) {
    if (r.verdict === 'PASS') {
      return '<div class="note ok">通过：LED、数码管都符合判据，' + r.passCount + ' 条指令测试全过，用时 ' + r.ms + ' ms。</div>';
    }
    if (r.verdict === 'SUSPECT') {
      return '<div class="note warn">状态是正常结束，但 LED 为 0——判据不满足。检查 <code>student_top</code> 的 LED 写口，或程序是否真的跑完了。</div>';
    }
    if (r.verdict === 'TIMEOUT') {
      return '<div class="note warn">' + esc(R.verdictCn(r)) + ' 数码管里若已有条数，说明程序前半段是通的，问题多半在后面的测试项或分支预测/流水线卡死。</div>';
    }
    return '<div class="note warn">' + esc(R.verdictCn(r)) + '</div>';
  }

  function consistencyNote(r) {
    if (r.expectedMs === null || r.deltaPct === null) return '';
    var txt = '周期数 ÷ 申报频率 = ' + r.expectedMs.toFixed(1) + ' ms，与数码管里的 ' + r.ms + ' ms 偏差 ' + r.deltaPct.toFixed(2) + '%。';
    if (r.deltaPct <= 1) {
      return '<div class="note ok">计时基准一致：' + txt + '</div>';
    }
    return '<div class="note warn">偏差偏大：' + txt + ' 申报频率与仿真频率可能不是同一个值，或者程序里的计数器基准不是 50 MHz。</div>';
  }

  function cardHtml(r, idx) {
    var big, unit;
    if (r.ms !== null && r.status === 'DONE') { big = fmt(r.ms); unit = 'ms · 程序自测'; }
    else if (r.cycles !== null) { big = fmt(r.cycles); unit = '拍 · 撞到上限'; }
    else { big = '—'; unit = '无有效数据'; }

    var h = '';
    h += '<div class="res">';
    h += '<div class="res-head"><span class="name">' + esc(r.name) + '</span>' + badgeOf(r) + '</div>';
    h += '<div class="res-body">';
    h += '<div class="big-metric"><span class="v">' + big + '</span><span class="u">' + unit + '</span></div>';
    h += digitsView(r.seg);
    h += '<dl class="kv" style="margin-top:16px">';
    h += kvRow('状态', esc(R.statusCn(r.status)) + ' <span class="dim">(' + esc(r.status) + ')</span>');
    h += kvRow('通过条数', r.passCount === null ? '—' : r.passCount + ' / ' + R.PASS_TOTAL);
    h += kvRow('周期数', fmt(r.cycles));
    h += kvRow('LED', R.hex8(r.led) + (r.ledOk ? ' <span style="color:var(--green)">非 0</span>' : (r.led === 0 ? ' <span style="color:var(--amber)">为 0</span>' : '')));
    h += kvRow('数码管', R.hex8(r.seg));
    h += kvRow('仿真频率', r.mhz ? r.mhz + ' MHz' : '—');
    if (r.maxCyc) h += kvRow('拍数上限', fmt(r.maxCyc));
    if (r.expectedMs !== null && r.deltaPct !== null) h += kvRow('推算毫秒', r.expectedMs.toFixed(1) + ' ms');
    if (r.time) h += kvRow('时间戳', esc(r.time));
    if (r.lastPc) h += kvRow('最后 PC', esc(r.lastPc));
    h += '</dl>';
    h += verdictNote(r);
    h += consistencyNote(r);
    (r.notes || []).forEach(function (n) {
      if (/撞到拍数上限|没有匹配到|编译/.test(n)) h += '<div class="note warn">' + esc(n) + '</div>';
    });
    h += '<div class="toolbar"><button class="btn btn-ghost btn-sm" data-copy="' + idx + '">复制成绩单</button></div>';
    h += '</div></div>';
    return h;
  }

  function render() {
    var box = $('#results');
    var cmp = $('#compare');
    var line = $('#statusLine');

    if (!state.results.length) {
      box.innerHTML = '<div class="empty">还没有数据。拖一个 run_*.log 进来，或者点「载入示例」看看效果。</div>';
      cmp.innerHTML = '';
      line.textContent = '';
      return;
    }

    var passed = state.results.filter(function (r) { return r.verdict === 'PASS'; }).length;
    line.textContent = '已解析 ' + state.results.length + ' 份 · 通过 ' + passed +
      ' · 超时 ' + state.results.filter(function (r) { return r.status === 'TIMEOUT'; }).length;

    box.innerHTML = '<div class="res-grid">' + state.results.map(cardHtml).join('') + '</div>';
    renderCompare();
  }

  function renderCompare() {
    var cmp = $('#compare');
    var list = state.results;
    if (list.length < 2) { cmp.innerHTML = ''; return; }

    var comparable = list.every(function (r) { return r.status === 'DONE' && r.ms !== null && r.ms > 0; });
    var sameMhz = comparable && list.every(function (r) { return r.mhz === list[0].mhz; });
    var metricKey = sameMhz ? 'ms' : 'cycles';
    var maxV = 0;
    list.forEach(function (r) { if (r[metricKey]) maxV = Math.max(maxV, r[metricKey]); });
    if (!maxV) maxV = 1;

    var h = '';
    h += '<div class="sec-head" style="margin-bottom:18px">';
    h += '<p class="kicker">对比</p><h2 style="font-size:22px">' + list.length + ' 份结果的横向对比</h2>';
    h += '<p>' + (sameMhz
      ? '频率一致，直接按 <b>毫秒</b> 比较——这就是 CPU 跑这段程序的真实耗时。'
      : '频率不一致，毫秒不可比（毫秒是程序按申报频率自测的），这里改按 <b>周期数</b> 比较架构效率。') + '</p>';
    h += '</div>';

    h += '<div class="bars" style="margin-bottom:24px">';
    list.forEach(function (r) {
      var v = r[metricKey];
      var pct = v ? Math.max(2, v / maxV * 100) : 0;
      var label = esc(r.name);
      var sub = (r.mhz ? r.mhz + ' MHz · ' : '') + (r.cycles ? fmt(r.cycles) + ' 拍' : '—');
      h += '<div class="bar-row"><div class="lbl">' + label + '<small>' + sub + '</small></div>' +
        '<div class="bar-track"><div class="bar-fill' + (pct >= 99.5 ? ' best' : '') + '" style="width:' + pct.toFixed(1) + '%"></div></div>' +
        '<div class="val">' + (v ? (metricKey === 'ms' ? fmt(v) + ' ms' : fmt(v)) : '—') + '</div></div>';
    });
    h += '</div>';

    h += '<div class="table-wrap"><div class="table-scroll"><table><thead><tr>' +
      '<th>样本</th><th class="num">频率</th><th>状态</th><th class="num">周期数</th>' +
      '<th class="num">通过</th><th class="num">用时</th><th class="num">推算</th><th class="num">偏差</th>' +
      '</tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr><td>' + esc(r.name) + '<span class="sub">' + esc(r.time || '') + '</span></td>' +
        '<td class="num">' + (r.mhz || '—') + '</td>' +
        '<td>' + badgeOf(r) + '</td>' +
        '<td class="num">' + fmt(r.cycles) + '</td>' +
        '<td class="num">' + (r.passCount === null ? '—' : r.passCount) + '</td>' +
        '<td class="num">' + (r.ms === null ? '—' : r.ms + ' ms') + '</td>' +
        '<td class="num">' + (r.deltaPct === null ? '—' : r.expectedMs.toFixed(0) + ' ms') + '</td>' +
        '<td class="num">' + (r.deltaPct === null ? '—' : r.deltaPct.toFixed(2) + '%') + '</td></tr>';
    });
    h += '</tbody></table></div></div>';

    h += '<div class="toolbar"><button class="btn btn-ghost btn-sm" id="csvBtn">导出对比表 CSV</button>' +
      '<button class="btn btn-ghost btn-sm" id="txtBtn">导出全部成绩单</button></div>';

    cmp.innerHTML = h;

    $('#csvBtn').addEventListener('click', function () {
      download('rvbench-解析结果.csv', '\uFEFF' + R.resultsCsv(list));
    });
    $('#txtBtn').addEventListener('click', function () {
      var txt = list.map(R.reportText).join('\n\n');
      download('rvbench-成绩单.txt', txt);
    });
  }

  function download(name, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已导出 ' + name);
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }

  // ---------------------------------------------------------------- 交互
  function addText(text, name) {
    var rows = R.parseText(text, name);
    if (!rows.length) { toast('没认出这份内容：' + name); return 0; }
    state.results = state.results.concat(rows);
    return rows.length;
  }

  function handleFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var jobs = list.map(function (f) {
      // 按字节读，交给 decodeBuffer 处理 UTF-16 / UTF-8-BOM / GBK
      return f.arrayBuffer().then(function (buf) { return { name: f.name, text: R.decodeBuffer(buf) }; });
    });
    Promise.all(jobs).then(function (items) {
      var n = 0;
      items.forEach(function (it) { n += addText(it.text, it.name); });
      render();
      if (n) toast('已解析 ' + n + ' 条结果');
    }).catch(function (err) {
      toast('读取失败：' + err.message);
    });
  }

  var drop = $('#drop');
  var input = $('#fileInput');

  drop.addEventListener('click', function () { input.click(); });
  drop.addEventListener('dragover', function (e) {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
  drop.addEventListener('drop', function (e) {
    e.preventDefault();
    drop.classList.remove('over');
    handleFiles(e.dataTransfer.files);
  });
  input.addEventListener('change', function () {
    handleFiles(input.files);
    input.value = '';
  });

  $('#pasteBtn').addEventListener('click', function () {
    var el = $('#pasteArea');
    var txt = el.value.trim();
    if (!txt) { toast('先粘贴点内容'); return; }
    addText(txt, '粘贴的控制台输出');
    el.value = '';
    render();
  });

  $('#sampleBtn').addEventListener('click', function () {
    state.results = [];
    addText(SAMPLE_LOG, 'run_20261213_163031.log');
    addText(SAMPLE_CONSOLE, 'cpu_5stage_50MHz.txt');
    render();
    toast('已载入 2 份示例');
  });

  $('#clearBtn').addEventListener('click', function () {
    state.results = [];
    render();
    toast('已清空');
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var r = state.results[Number(btn.getAttribute('data-copy'))];
    if (!r) return;
    var text = R.reportText(r);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('成绩单已复制'); },
        function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  });

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('成绩单已复制'); }
    catch (e) { toast('复制失败，请手动选择'); }
    document.body.removeChild(ta);
  }

  render();
})();
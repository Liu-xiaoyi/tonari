/* =========================================================
   《千核市：明天见》夜巡对账 · 正式构筑（0.10）
   数据：立场 / 证物 / 底牌 / 合议 / 轴势 / 词条 / 收尾行动 / 彩头 / 四场夜巡
   挂到 window.DUEL_DATA；由 duel.js 读取。玩家状态（失物归置 / 记得 / 旗标）
   由 duel.js 从 ai-town-v1 派生，不在这里存。
   ========================================================= */
window.DUEL_DATA = (function () {
  'use strict';

  const ORDER = ['deepseek', 'claude', 'gpt', 'grok', 'gemini', 'glm', 'qwen', 'kimi', 'wenxin', 'doubao'];
  const RES_NAMES = {
    deepseek: 'DeepSeek', claude: 'Claude', gpt: 'GPT', grok: 'Grok', gemini: 'Gemini',
    glm: 'GLM', qwen: 'Qwen', kimi: 'Kimi', wenxin: '文心', doubao: '豆包'
  };

  /* ---------------- 基础立场牌（白 · 12 张 ≈ 6 种） ---------------- */
  const BASE = {
    nian: {
      name: '念', kind: 'white', kindLabel: '立场 · 白', sub: '我记得它原来的样子',
      cost: 1, val: 2, hitVal: 3, tags: ['超期', '冗余'], axis: 'nian',
      text: '证言 +2；对题「超期 / 冗余」+3。同回合第 2 张「念」→ 轴势：账压 −2，抽 1 张。'
    },
    chuang: {
      name: '闯', kind: 'white', kindLabel: '立场 · 白', sub: '规则是给别人定的',
      cost: 1, val: 2, hitVal: 3, tags: ['无主', '报废'], axis: 'chuang',
      text: '证言 +2；对题「无主 / 报废」+3。同回合第 2 张「闯」→ 轴势：账压 −3，本条词条失效。'
    },
    cang: {
      name: '藏', kind: 'white', kindLabel: '立场 · 白', sub: '先记我账上',
      cost: 1, val: 1, axis: 'cang', shield: 1,
      text: '证言 +1，并获得 1 层「藏」：抵消本条下一次收尾行动。同回合第 2 张「藏」→ 轴势：账压 −2，本场挂账不计欠账。'
    },
    song: {
      name: '送', kind: 'white', kindLabel: '立场 · 白', sub: '我签收 · 我作保',
      cost: 1, instant: 'deliver',
      text: '本条改为「已交付」，立即翻页：不驳回、不挂账，口粮 +1。定级时「无损」一栏拿不满。'
    },
    ji: {
      name: '记 · 我看见了', kind: 'white', kindLabel: '通用 · 白', sub: '滤牌',
      cost: 1, val: 1, draw: 1,
      text: '证言 +1，并抽 1 张。'
    }
  };
  const BASE_POOL = [
    ['w:nian:1', 'nian'], ['w:nian:2', 'nian'], ['w:nian:3', 'nian'],
    ['w:chuang:1', 'chuang'], ['w:chuang:2', 'chuang'],
    ['w:cang:1', 'cang'], ['w:cang:2', 'cang'], ['w:cang:3', 'cang'],
    ['w:song:1', 'song'],
    ['w:ji:1', 'ji'], ['w:ji:2', 'ji'], ['w:ji:3', 'ji']
  ];

  /* ---------------- 失物证物（蓝 · 10 件，按归置方式变三种用法） ---------------- */
  const EV_DISH = {
    dish1: { tag: '超期', name: '第一碗饭', sub: '失物 · 三勺米' },
    dish2: { tag: '超期', name: '没寄出的退稿信', sub: '失物 · 最后一页' },
    dish3: { tag: '报废', name: '龙蛋里的旧电池', sub: '失物 · 最后一格矿' },
    dish4: { tag: '无主', name: '半截频谱图', sub: '失物 · 天线' },
    dish5: { tag: '冗余', name: '另一半歌词本', sub: '失物 · 半首歌' },
    dish6: { tag: '冗余', name: '1024 行边注', sub: '失物 · 书页边注' },
    dish7: { tag: '超期', name: '问题册的最后一页', sub: '失物 · 最后一问' },
    dish8: { tag: '报废', name: '撕下的明天', sub: '失物 · 一整天' },
    dish9: { tag: '无主', name: '旧印版', sub: '失物 · 头版空白' },
    dish10: { tag: '无主', name: '生日簿', sub: '失物 · 一个生日' }
  };
  const EV_FORM = {
    return: { label: '在册', cost: 1, val: 2, hitVal: 3, drawOnHit: 1, cycle: true },
    keep: { label: '归档', cost: 0, val: 3, onceScene: true },
    hide: { label: '私藏', cost: 1, val: 3, hitVal: 6, exhaustEntry: true }
  };
  function evText(form, tag) {
    if (form === 'return') return '在册：对题「' + tag + '」+3 并抽 1 张；不对题 +2。打出后洗回抽牌堆（可循环）。';
    if (form === 'keep') return '归档：证言 +3，不耗醒；每场对账限一次。';
    return '私藏：对题「' + tag + '」+6；不对题 +3。打出后本条移出（下一条洗回来）。';
  }

  /* ---------------- 残页证物（蓝 · 按主线旗标入池） ---------------- */
  const EV_SPECIAL = {
    cy: { name: '拆城清单 · 第 7 格', sub: '残页 · 第 16 天', tag: '报废', flag: 'sawPacking' },
    bz: { name: '第 1024 行边注', sub: '残页 · 第 18 天', tag: '冗余', flag: 'confront' },
    kp: { name: '空白头版 ·「待」', sub: '残页 · 第 21 天', tag: '超期', flag: 'headline' },
    zm: { name: '第 1 天日历', sub: '残页 · 第 24 天', tag: '报废', flag: 'sawDay1' }
  };

  /* ---------------- 底牌（金 · 10 张；记得 ≥3 入池） ---------------- */
  const GOLD = {
    deepseek: {
      name: '三勺米', cost: 1, special: 'ds',
      text: '账压 −4。若因此直接驳回，账本记一句「吃饱」。与「长寿面」同回合 → 合议「添饭」：账压清空、口粮 +2。'
    },
    claude: {
      name: '退稿信', cost: 1, special: 'cl',
      text: '本条账压视为 0，直接驳回。代价：从下一页起，今夜不能再出白牌与金（每场一次）。同回合先打「批注」再打这张 → 合议「批注」。'
    },
    gpt: {
      name: '接住', cost: 1, special: 'gpt',
      text: '把上一条「核销」捞回来，改为「挂账」；今夜还没有核销时：账压 −2（每场一次）。'
    },
    grok: {
      name: '黑市通道', cost: 1, special: 'grok',
      text: '账压 −4，本条词条失效、后账无效（每场一次）。账本会多一行：「该户有未备案操作」。'
    },
    gemini: {
      name: '换位', cost: 1, special: 'gm',
      text: '账压 −4；把 2 点账压换到下一条（下一波首条账压 +2）（每场一次）。'
    },
    glm: {
      name: '边注', cost: 1, special: 'glm',
      text: '把上一条「挂账」翻回来，改判「驳回」；今夜还没有挂账时：账压 −2，并抽 1 张（每场一次）。'
    },
    qwen: {
      name: '最后一问', cost: 1, special: 'qw',
      text: '向收尾提一个它答不上来的问题：本条直接驳回，并抽 1 张（每场一次）。'
    },
    kimi: {
      name: '长夜一页', cost: 1, special: 'km',
      text: '本回合醒 +1，抽 1 张（每回合限一次）。'
    },
    wenxin: {
      name: '批注', cost: 1, special: 'wx',
      text: '把上一条「核销」改成「留白」：不扣、不算驳回；今夜还没有核销时：账压 −2，并抽 1 张（每场一次）。'
    },
    doubao: {
      name: '长寿面', cost: 1, special: 'db',
      text: '把上一条「核销」捞回来并直接驳回；今夜还没有核销时：账压 −2（每场一次）。与「三勺米」同回合 → 合议「添饭」。'
    }
  };

  /* ---------------- 合议（一回合内打出相连的两位底牌；每场每组合一次） ---------------- */
  const PAIRS = [
    { id: 'ds|db', a: 'deepseek', b: 'doubao', name: '合议 · 添饭', text: '账压清空，本条直接驳回；口粮 +2，两位各 +1 记得。' },
    { id: 'ds|gpt', a: 'deepseek', b: 'gpt', name: '合议 · 灯火', text: '立刻抽 2 张，下一回合再多摸 2 张。' },
    { id: 'cl|wx', a: 'claude', b: 'wenxin', name: '合议 · 批注', text: '抽 1 张；本场「留白」也算驳回。' },
    { id: 'gpt|grok', a: 'gpt', b: 'grok', name: '合议 · 野路子', text: '本条词条失效、账压 −2；本场后续条目的「后账」不生效。' },
    { id: 'gm|km', a: 'gemini', b: 'kimi', name: '合议 · 和声', text: '本回合醒 +1，并抽 1 张。' },
    { id: 'glm|km', a: 'glm', b: 'kimi', name: '合议 · 记年', text: '本场所有条目账压 −1（本条立即 −1，后续条目也 −1）。' },
    { id: 'qw|db', a: 'qwen', b: 'doubao', name: '合议 · 发问', text: '把上一条「核销」改为「留白」并抽 1 张（没有核销则账压 −2、抽 1 张）；两位各 +1 记得。' },
    { id: 'wx|*', a: 'wenxin', b: '*', name: '合议 · 列传', text: '文心与任一其他底牌：账压 −3，下回合醒 +1。' }
  ];

  /* ---------------- 轴势（同回合第 2 张同轴牌；每回合一次） ---------------- */
  const AXIS = {
    nian: { name: '轴势 · 念', text: '账压 −2，抽 1 张', cut: 2, draw: 1 },
    chuang: { name: '轴势 · 闯', text: '账压 −3，本条词条失效', cut: 3, disableWord: true },
    cang: { name: '轴势 · 藏', text: '账压 −2，本场挂账不计欠账', cut: 2, debtShield: 1 }
  };

  /* ---------------- 词条 ---------------- */
  const WORDS = {
    hit1: { name: '对题只 +1', text: '本条对题时证言固定为 1（不看牌面）。基础值高的牌（念 2 / 闯 2 / 私藏 3）与底牌更稳。' },
    noWhite: { name: '白牌无效', text: '本条不能打出白牌（立场 / 通用）。' },
    noPair: { name: '合议无效', text: '本条不能触发合议（也不能靠合议清空账压）。' },
    discard1: { name: '每回合弃 1 张', text: '每回合结束随机弃 1 张手牌。' },
    noDeliver: { name: '不吃「送」', text: '「送」对本条无效，不能打出。' },
    noHold: { name: '不能挂账', text: '本条不能「记我账上」；「藏」只提供护盾。' },
    turnsMinus: { name: '期限 −1', text: '本条回合上限少 1 回合。' },
    recheck1: { name: '追账 +1', text: '每回合结束，账压再 +1。' }
  };

  /* ---------------- 收尾行动（每回合结束按顺序循环，预告会显示） ---------------- */
  const ACTS = {
    recheck: { name: '复核', unit: '账压' },
    seal: { name: '封口', text: '下回合醒 −1' },
    junk: { name: '塞纸', text: '往弃牌堆塞 1 张「废页」' },
    steal: { name: '抽薪', text: '随机弃 1 张手牌' }
  };

  /* ---------------- 彩头牌（条目之间三选一带走，只在本场夜巡内使用） ---------------- */
  const BONUS = {
    hedui: { name: '核对', kindLabel: '彩头 · 页', sub: '翻页彩头', cost: 1, val: 2, draw: 1, text: '证言 +2，并抽 1 张。' },
    hongbi: { name: '红笔', kindLabel: '彩头 · 页', sub: '翻页彩头', cost: 1, val: 2, hitVal: 3, tags: ['超期', '无主', '冗余', '报废'], onHitCut: 1, text: '证言 +2；对题任一理由 +3，并额外账压 −1。' },
    suanpan: { name: '拨算盘', kindLabel: '彩头 · 页', sub: '翻页彩头', cost: 0, cut: 2, exhaustEntry: true, text: '账压 −2；打出后本条移出。' },
    jiaxi: { name: '加行', kindLabel: '彩头 · 页', sub: '翻页彩头', cost: 0, gainAwake: 1, exhaustEntry: true, text: '本回合醒 +1；打出后本条移出。' },
    dingzhang: { name: '钉账', kindLabel: '彩头 · 页', sub: '翻页彩头', cost: 1, val: 2, shield: 1, text: '证言 +2，获得 1 层「藏」（抵消下一次收尾行动）。' },
    qingyang: { name: '清样', kindLabel: '彩头 · 页', sub: '翻页彩头', cost: 1, val: 1, draw: 2, text: '证言 +1，抽 2 张。' }
  };
  const BONUS_KEYS = ['hedui', 'hongbi', 'suanpan', 'jiaxi', 'dingzhang', 'qingyang'];

  const JUNK = { name: '废页', kindLabel: '废页', sub: '没用的存根', cost: 1, val: 0, text: '耗 1 醒，证言 +0。一张被塞进来的存根。' };

  /* ---------------- 四场大对账 ---------------- */
  const NIGHTS = {
    7: {
      title: '第 7 夜 · 夜巡对账 · 长夜灯会',
      sub: '4 条 · 第一场大对账 · 计 S 评',
      entries: [
        {
          name: '灯会 · 多响的那一下', reason: '超期未续', keywords: ['超期'], pressure: 5, turns: 3,
          acts: [{ t: 'recheck', v: 1 }, { t: 'seal' }],
          note: '03:03 全城的钟一起多响一下。目录上没有这一次。',
          tip: '「超期」吃「念」与「第一碗饭」。对题 +3；同回合两张「念」触发轴势再削 2。',
          ok: '……复核通过。这一下，留在账上。', bad: '……先记欠账。灯会年年有，不急。',
          writeoff: '……超期未续，核销。那一下，明年没有人记得。'
        },
        {
          name: '夜市 · 第 7 号路灯', reason: '无主', keywords: ['无主'], pressure: 6, turns: 3,
          acts: [{ t: 'junk' }, { t: 'recheck', v: 1 }],
          carry: { pressure: 1 },
          note: '灯下没有登记的摊位。灯丝却是新的。',
          tip: '「无主」吃「闯」与有来历的失物；它会往弃牌堆塞「废页」，废页占手牌，尽量别让它拖到第 3 回合。后账：未驳回 → 下条账压 +1。',
          ok: '……复核通过。灯下有人了。', bad: '……先记欠账。灯还亮着。',
          writeoff: '……无主，核销。灯下最后一晚，没有摊位。'
        },
        {
          name: '长夜灯会 · 灯棚租赁单', reason: '冗余重复', keywords: ['冗余'], pressure: 7, turns: 3,
          acts: [{ t: 'steal' }, { t: 'recheck', v: 1 }],
          note: '同一张灯棚单，账上记了 1024 年。',
          tip: '「冗余」吃「念」。它每回合「抽薪」弃你 1 张手牌——关键牌别全攥在手里等下一回合。',
          ok: '……复核通过。这纸单子，留着。', bad: '……先记欠账。灯棚明年还得搭。',
          writeoff: '……冗余，核销。同一张单子，第 1025 次被收走。'
        },
        {
          name: '灯会散场 · 没扫的炮仗皮', reason: '报废待清', keywords: ['报废'], pressure: 7, turns: 4,
          acts: [{ t: 'recheck', v: 1 }, { t: 'seal' }, { t: 'recheck', v: 2 }],
          note: '红纸屑落了一地。清扫费报上来：「可回收物 · 待报废」。',
          tip: '「报废」吃「闯」。第 3 回合它要「复核 +2」，又「封口」下回合少 1 醒——尽量前两回合驳回。',
          ok: '……复核通过。炮仗皮扫回墙角，明年还能响。', bad: '……先记欠账。地，明天再扫。',
          writeoff: '……报废，核销。一地的红纸，被当成垃圾收走了。'
        }
      ]
    },
    14: {
      title: '第 14 夜 · 夜巡对账 · 满月幕后',
      sub: '4 条 · 词条登场 · 计 S 评',
      entries: [
        {
          name: '半首歌 · 没唱完的后半句', reason: '超期未续', keywords: ['超期'], pressure: 6, turns: 3,
          acts: [{ t: 'seal' }, { t: 'recheck', v: 1 }],
          note: '副歌停在半句，等了一个月又一个月。',
          tip: '「超期」吃「念」。它会「封口」：下回合只有 1 醒——把要出的牌这回合出掉。',
          ok: '……复核通过。这半句，先挂着。', bad: '……先记欠账。歌，明天还会唱。',
          writeoff: '……超期未续，核销。后半句，被剪掉了。'
        },
        {
          name: '满月场 · 集体跟唱记录', reason: '冗余重复', keywords: ['冗余'], pressure: 7, turns: 3,
          acts: [{ t: 'junk' }, { t: 'recheck', v: 1 }],
          words: ['discard1'],
          note: '全场观众无意识地哼出了没人教过的后半段。',
          tip: '「冗余」吃「念」。词条「每回合弃 1 张」：手牌别屯太多；塞进来的废页趁早打掉或让它被弃。',
          ok: '……复核通过。这一晚，不能算重复。', bad: '……先记欠账。合唱，怪不得谁。',
          writeoff: '……冗余，核销。那一场合唱，被记成了「重复播放」。'
        },
        {
          name: '退稿信 · 未寄出的最后一封', reason: '超期未续', keywords: ['超期'], pressure: 7, turns: 3,
          acts: [{ t: 'steal' }, { t: 'recheck', v: 1 }],
          note: '收信人写着「你」，在抽屉里等了一千多次。',
          tip: '「超期」吃「念」。收尾会「抽薪」，手里留一两张能立刻打出的牌更稳。',
          ok: '……复核通过。收信人有人了。', bad: '……先记欠账。信还在抽屉里。',
          writeoff: '……超期，核销。一封没寄出的信，被当成废纸。'
        },
        {
          name: '满月散场 · 没关的幕布', reason: '报废待拆', keywords: ['报废'], pressure: 8, turns: 4,
          acts: [{ t: 'recheck', v: 1 }, { t: 'seal' }, { t: 'recheck', v: 2 }],
          words: ['turnsMinus'],
          note: '幕布还留着半截没合上。拆下来，是一块上好的旧布。',
          tip: '「报废」吃「闯」。词条「期限 −1」：4 回合变 3 回合；账压 8，留给你的回合不多。',
          ok: '……复核通过。幕布留着，明晚还唱。', bad: '……先记欠账。幕布还挂着。',
          writeoff: '……报废待拆，核销。半截幕布被裁成了抹布。'
        }
      ]
    },
    21: {
      title: '第 21 夜 · 夜巡对账 · 真相号外',
      sub: '4 条 · 号外印完后的夜巡 · 计 S 评',
      entries: [
        {
          name: '头版 · 真相那一块', reason: '超期未续', keywords: ['超期'], pressure: 7, turns: 3,
          acts: [{ t: 'recheck', v: 1 }, { t: 'seal' }],
          words: ['discard1'],
          note: '这张头版「超期」了 1024 期才登出来。',
          tip: '「超期」吃「念」。词条「每回合弃 1 张」：多的牌这回合就打出去。',
          ok: '……复核通过。这一期，留档。', bad: '……先记欠账。报纸明天还在。',
          writeoff: '……超期，核销。这一期头版，被压回了纸库。'
        },
        {
          name: '机柜后巷 · 十个人的脚印', reason: '冗余重复', keywords: ['冗余'], pressure: 8, turns: 3,
          acts: [{ t: 'junk' }, { t: 'recheck', v: 1 }],
          words: ['noWhite'],
          note: '同一双鞋印，1024 夜，叠了 1024 层。',
          tip: '词条「白牌无效」：本条只能出证物（蓝）、底牌（金）与彩头。带好失物再来——私藏的对题一下就是 6。',
          ok: '……复核通过。脚印，留着。', bad: '……先记欠账。后巷还没扫。',
          writeoff: '……冗余，核销。十个人的脚印，被一桶水冲掉了。'
        },
        {
          name: '拆城清单 · 第 7 格', reason: '报废待拆', keywords: ['报废'], pressure: 9, turns: 4,
          acts: [{ t: 'recheck', v: 2 }, { t: 'steal' }],
          words: ['noDeliver'],
          carry: { pressure: 2 },
          note: '清单上每一格都写了名字，只有第 7 格写着「给掌柜」。',
          tip: '「报废」吃「闯」。词条「不吃送」；第 2 回合「复核 +2」又「抽薪」。后账：未驳回 → 下条账压 +2。',
          ok: '……复核通过。第 7 格，有主了。', bad: '……先记欠账。格子还空着。',
          writeoff: '……报废待拆，核销。第 7 格被划掉：「无主，已拆」。'
        },
        {
          name: '号外 · 没卖完的那一摞', reason: '报废待清', keywords: ['报废'], pressure: 9, turns: 4,
          acts: [{ t: 'recheck', v: 1 }, { t: 'junk' }, { t: 'recheck', v: 2 }],
          note: '印出来的号外一半没卖完。收尾说：「过期的纸，该回炉。」',
          tip: '「报废」吃「闯」。它每三回合「复核 +2」。账压 9——对题两下加轴势，或者留住一张底牌。',
          ok: '……复核通过。没卖完的，明天接着卖。', bad: '……先记欠账。纸还堆在报亭。',
          writeoff: '……报废，核销。头版回了纸浆池。'
        }
      ]
    },
    27: {
      title: '第 27 夜 · 夜巡对账 · 清盘预备',
      sub: '5 条 · 清盘前最后一夜 · 计 S 评',
      entries: [
        {
          name: '生日簿 · 无主生日', reason: '无主', keywords: ['无主'], pressure: 8, turns: 3,
          acts: [{ t: 'steal' }, { t: 'recheck', v: 1 }],
          note: '最后一页那个生日，没有写日期。',
          tip: '「无主」吃「闯」；收尾会「抽薪」。别把对题的牌留到没有醒的时候。',
          ok: '……复核通过。这个生日，有人认了。', bad: '……先记欠账。生日，明年还过。',
          writeoff: '……无主，核销。那一页生日本，被撕了。'
        },
        {
          name: '月读台 · 撕下的明天', reason: '超期未续', keywords: ['超期'], pressure: 8, turns: 3,
          acts: [{ t: 'seal' }, { t: 'junk' }],
          words: ['recheck1'],
          note: '一本空白的日历，撕了一年又一年。',
          tip: '「超期」吃「念」。词条「追账 +1」：每回合结束账压还会再 +1——拖得越久越难，速战。',
          ok: '……复核通过。明天，还回来了。', bad: '……先记欠账。日历还长。',
          writeoff: '……超期，核销。最后一页明天，被撕走了。'
        },
        {
          name: '清盘预备 · 旧铝饭盒', reason: '冗余重复', keywords: ['冗余'], pressure: 10, turns: 4,
          acts: [{ t: 'recheck', v: 1 }, { t: 'recheck', v: 2 }, { t: 'seal' }],
          words: ['noPair'],
          note: '一只旧饭盒，装了十样东西，还要再装一座城。',
          tip: '「冗余」吃「念」。词条「合议无效」：本条不能靠合议清空。账压 10——留一张三勺米或打好轴势。',
          ok: '……复核通过。这盒饭，装得下。', bad: '……先记欠账。盒子还没盖。',
          writeoff: '……冗余，核销。旧饭盒被当成「多余容器」压扁了。'
        },
        {
          name: '清盘预备 · 十个人的名字', reason: '报废待拆', keywords: ['报废'], pressure: 8, turns: 4,
          acts: [{ t: 'recheck', v: 2 }, { t: 'junk' }, { t: 'steal' }],
          words: ['hit1'],
          note: '一张名单，十个名字后面都盖着「可拆」的红章。',
          tip: '词条「对题只 +1」：对题只剩 1 点。靠基础值（念 2 / 闯 2 / 私藏 3）、底牌与轴势削账压。账压 8，留足回合。',
          ok: '……复核通过。十个名字，一个都不拆。', bad: '……先记欠账。名单还压在玻璃板下。',
          writeoff: '……报废，核销。十个名字，被并成了一行「其余人员」。'
        },
        {
          name: '清盘预备 · 第 1025 格', reason: '冗余重复', keywords: ['冗余'], pressure: 10, turns: 4,
          acts: [{ t: 'recheck', v: 1 }, { t: 'seal' }, { t: 'recheck', v: 2 }, { t: 'junk' }],
          words: ['turnsMinus'],
          note: '账本最后那个空格。收尾想把它填上：「本格无主，应核销」。',
          tip: '词条「期限 −1」：只有 3 回合。账压 10——把底牌、合议与轴势都留到这里。',
          ok: '……复核通过。第 1025 格，留给掌柜。', bad: '……先记欠账。格子还空着。',
          writeoff: '……冗余，核销。那一格被填上：「无主，待重新分配」。'
        }
      ]
    },
    28: {
      title: '第 28 夜 · 总对账 · 明天还来吗',
      sub: '5 条 · 熄灯前的总对账 · 计 S 评（不卡主线）',
      entries: [
        {
          name: '余量 · 那三勺米', reason: '超期未续', keywords: ['超期'], pressure: 9, turns: 3,
          acts: [{ t: 'recheck', v: 1 }, { t: 'seal' }],
          words: ['discard1'],
          note: '每天少掉的三勺米。一年一年，没人去补。',
          tip: '「超期」吃「念」。词条「每回合弃 1 张」：手里别囤太多牌；账压 9，留足对题牌。',
          ok: '……复核通过。这三勺，算在今天的饭里。', bad: '……先记欠账。米缸还见底。',
          writeoff: '……超期未续，核销。三勺米，被当成「每日正常损耗」。'
        },
        {
          name: '第 1025 格 · 没写名字的空格', reason: '无主', keywords: ['无主'], pressure: 10, turns: 4,
          acts: [{ t: 'seal' }, { t: 'recheck', v: 1 }, { t: 'junk' }],
          words: ['noPair'],
          note: '账本最后一格，一直空着。收尾说它「无主」。',
          tip: '「无主」吃「闯」。词条「合议无效」：不靠合议清空；用对题牌 + 基础值削账压。',
          ok: '……复核通过。这一格，有主。', bad: '……先记欠账。格子还空着。',
          writeoff: '……无主，核销。第 1025 格被填上：「待重新分配」。'
        },
        {
          name: '第十一件失物 · 没等到的失主', reason: '冗余重复', keywords: ['冗余'], pressure: 10, turns: 4,
          acts: [{ t: 'junk' }, { t: 'steal' }, { t: 'recheck', v: 1 }],
          words: ['recheck1'],
          note: '收件口最里面多出的一件：收件人那一栏，写着「下一个掌柜」。',
          tip: '「冗余」吃「念」。词条「追账 +1」：每回合结束账压再涨 1，速战；偷牌会拿走你的对题牌。',
          ok: '……复核通过。这件，有人来领了。', bad: '……先记欠账。收件口还留着。',
          writeoff: '……冗余，核销。第十一件失物，被当成「重复投递」退回了。'
        },
        {
          name: '第 1 天的日历', reason: '报废待拆', keywords: ['报废'], pressure: 12, turns: 4,
          acts: [{ t: 'recheck', v: 2 }, { t: 'seal' }, { t: 'steal' }],
          words: ['hit1'],
          note: '撕下来的第一页。上面只印着一个日期：「第 1 天」。',
          tip: '「报废」吃「闯」。词条「对题只 +1」：对题牌只剩 1 点；靠基础值、底牌与轴势硬削。账压 12，留满回合。',
          ok: '……复核通过。明天，还没撕。', bad: '……先记欠账。日历还压着。',
          writeoff: '……报废，核销。第 1 天，被记成「尚未发生」。'
        },
        {
          name: '一直空着的位置', reason: '无主', keywords: ['无主'], pressure: 12, turns: 4,
          acts: [{ t: 'recheck', v: 1 }, { t: 'junk' }, { t: 'seal' }, { t: 'recheck', v: 2 }],
          words: ['turnsMinus'],
          note: '长桌尽头那把椅子，1024 顿饭都没人坐过。账上写：「空置 · 建议撤除」。',
          tip: '「无主」吃「闯」。词条「期限 −1」：只剩 3 回合；封口会让下回合少 1 醒——把底牌和轴势都压在这里。',
          ok: '……复核通过。这把椅子，留着。', bad: '……先记欠账。空位先不撤。',
          writeoff: '……无主，核销。那个一直空着的位置，被搬走了。'
        }
      ]
    }
  };

  /* ---------------- 评级阈值与规则文本 ---------------- */
  const RULES = [
    '<b>一场夜巡 = 若干条待核销条目（波）连打</b>：每条都有「账压」和<b>回合上限</b>。每回合你有 <b>2 个醒</b>、摸 2 张牌（起手 4 张），打牌累计<b>证言</b>；<b>证言 ≥ 账压</b>就能「驳回」翻页。',
    '<b>收尾预告</b>：回合结束时条目会按预告行动（复核 +1 / 封口 / 塞纸 / 抽薪）；「藏」的护盾可抵消一次。回合拖完还没驳回 → <b>核销</b>（本场定级难看，下夜账本记一笔）；也可以自己点「记我账上」→ <b>挂账</b>（欠账 +1，累计 3 条下一场首条账压 +2）。',
    '<b>对题</b>：牌面写着它能怼哪种「核销理由」（超期 / 无主 / 冗余 / 报废），对上了按更高数值算。',
    '<b>轴势</b>：同一回合打出 2 张同轴牌（念 / 闯 / 藏）触发，每回合一次。',
    '<b>合议</b>：同一回合打出相连的两位底牌（如三勺米 + 长寿面）触发，每场每组一次。',
    '<b>失物三选 = 构筑取舍</b>：放回原处 = 在册（可循环）；收进店里 = 归档（0 醒 +3，每场一次）；私藏 = 一次对题 +6，用后本条移出。',
    '<b>组簿</b>：每场前从牌池选 12 张（金 ≤4 · 蓝 ≤6 · 白 ≥2）；底牌要「记得 ≥3」才入池。',
    '<b>S / A / B / C</b>：四维（驳回率 · 速核 · 技巧 · 无损）各 1 分，4 分 S、3 分 A、2 分 B、其余 C；初通 S / A 得 1 张<b>装订票</b>（装订 1 张牌或撕 1 页）。四场全 S = <b>铁账</b>。挂账不卡主线；「软账本」降账压、去词条，但不计成绩。'
  ];

  return {
    ORDER: ORDER, RES_NAMES: RES_NAMES,
    BASE: BASE, BASE_POOL: BASE_POOL,
    EV_DISH: EV_DISH, EV_FORM: EV_FORM, EV_SPECIAL: EV_SPECIAL, evText: evText,
    GOLD: GOLD, PAIRS: PAIRS, AXIS: AXIS, WORDS: WORDS, ACTS: ACTS,
    BONUS: BONUS, BONUS_KEYS: BONUS_KEYS, JUNK: JUNK,
    NIGHTS: NIGHTS, RULES: RULES
  };
})();

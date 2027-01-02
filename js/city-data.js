/* =========================================================
   《千核市：明天见》0.11 ·「第 1 天之后」第一章《补圈》
   数据：十店 / 产出 / 缺什么 / 疲劳台词 / 便条 / 市长信箱 /
         夜市 / 街上见闻 / 16 政令 / 周审计模板 / 开场与章末
   挂到 window.CITY_DATA；由 city.js 读取。城市状态存进 ai-town-v1.city。
   ========================================================= */
window.CITY_DATA = (function () {
  'use strict';

  const RES_LABEL = { rice: '米', power: '电', paper: '纸', coin: '核币' };
  const RES_ICO = { rice: '🍚', power: '⚡', paper: '📜', coin: '🪙' };
  const RES_KEYS = ['rice', 'power', 'paper', 'coin'];
  const WAKES = ['晨醒 · 晨会', '午醒 · 巡城', '暮醒 · 市长信箱', '夜醒 · 夜市'];
  const WAKES_SHORT = ['晨醒', '午醒', '暮醒', '夜醒'];
  const LOADS = [
    { v: 0, name: '照常', hint: '产出一倍，疲劳每天 −1。' },
    { v: 1, name: '加班', hint: '产出 ×1.5（向上取整），疲劳每天 +1。连加两天硬撑，第三天透支。' },
    { v: 2, name: '歇业', hint: '今天不出货，疲劳每天 −2。' }
  ];
  const FATIGUE_LABEL = ['轻快', '稳', '硬撑', '透支'];

  /* ---------------- 十座店（每座 3 级） ----------------
     out: 各资源 [1 级, 2 级, 3 级] 每日基础产出
     renown: 每日城望 [1 级, 2 级, 3 级]（缺省 0）
     eff: 全城产出倍率 [1 级, 2 级, 3 级]（只有 Kimi 的钟楼）
     eatOff: 「吃一顿」米耗减免 [1 级, 2 级, 3 级]（只有豆包）
     eatTwo: 吃一顿可多带一个人（3 级豆包）
     req3: 升 3 级的额外门槛（城望 + 该居民「记得」）
  */
  const SHOPS = [
    {
      id: 'deepseek', shop: '算力食堂',
      lvNames: ['算力食堂 · 粥摊', '算力食堂', '暖房 · 中央厨房'],
      out: { rice: [3, 5, 8] },
      cost2: { rice: 5, power: 6, coin: 11 },
      cost3: { rice: 10, power: 9, coin: 20 },
      req3: { renown: 12, trust: 3 },
      lack: '缺三勺米',
      circle: '补上「三勺米」：灶上多添一口锅，谁来了都有热饭。',
      fillSay: '……灶上多添了一口锅。以后谁来，都有一碗热的。',
      lv3Say: '暖房的火一整天都不灭。半夜来的人，也能自己盛一碗。',
      hardLine: '……不困。锅里还温着。',
      burnNarr: '算力食堂的灯还亮着，灶台是冷的。大肥鱼不在。',
      thanks: '……多吃点。',
      night: ['……夜里这锅汤，我多煨了一会儿。', '吃饭的时候别想账。先吃完。']
    },
    {
      id: 'claude', shop: '大小姐出版社',
      lvNames: ['油印小铺', '大小姐出版社', '城市图书馆 · 档案局'],
      out: { paper: [1, 2, 4] },
      cost2: { paper: 5, coin: 11, rice: 3 },
      cost3: { paper: 9, coin: 20, power: 5 },
      req3: { renown: 12, trust: 3 },
      lack: '缺最后一页',
      circle: '补上「最后一页」：留一页空白，让读的人自己写。',
      fillSay: '最后一页留着，让读的人自己写……这、这样才不算断更！',
      lv3Say: '档案局的灯通宵开着。谁想读哪一页，都能来翻。',
      hardLine: '请、请稍等……这一页马上就校完了。',
      burnNarr: '出版社的灯亮着，油印机空转。橙发大小姐不在。',
      thanks: '请、请慢用——啊不是，请慢读！',
      night: ['这、这页我改到第三遍了……你也还没睡吗？', '请慢用——啊，是对你说「晚安」。']
    },
    {
      id: 'gpt', shop: '龙巢矿洞',
      lvNames: ['小矿灯', '龙巢矿洞', '全城灯网 · 发电站'],
      out: { power: [2, 4, 7] },
      cost2: { rice: 5, power: 4, coin: 11 },
      cost3: { rice: 10, coin: 20, paper: 6 },
      req3: { renown: 14, trust: 3 },
      lack: '缺一格电',
      circle: '补上「一格电」：电池不再只够亮一盏灯，要亮就亮一整条街。',
      fillSay: '以前电池只够亮一盏灯。现在——整条街都归我罩。',
      lv3Say: '第 C4 格这次装的是电，不是私藏。灯网一直连到城门。',
      hardLine: '……没事，我还可以再值一宿。',
      burnNarr: '矿洞口的灯全亮着，风箱没有响。银发龙娘不在。',
      thanks: '给，拿着。稳稳的。',
      night: ['灯我留了一盏。你回去的时候，路是亮的。', '……不困。守完这班，明天还稳。']
    },
    {
      id: 'grok', shop: '夜市杂货铺',
      lvNames: ['地摊', '夜市杂货铺', '夜市大街 · 对外窗口'],
      out: { coin: [2, 4, 6] },
      cost2: { paper: 4, coin: 12 },
      cost3: { coin: 22, paper: 8, power: 4 },
      req3: { renown: 12, trust: 3 },
      lack: '缺天线',
      circle: '补上「天线」：不偷着发报了，把天线接到外面去。',
      fillSay: '天线接进来了。以后不用偷着发报，直接喊他们来看夜市。',
      lv3Say: '夜市大街从巷口一直摆到城门。窗口开着，外面的人也看得到灯。',
      hardLine: '规则是给别人定的——包括睡觉时间。',
      burnNarr: '杂货铺的招牌还转着，摊子没人收。夜市摊主不在。',
      thanks: '拿去，算你便宜了。',
      night: ['这个点还开着的摊子，卖的不是货，是伴儿。', '规则是给别人定的——包括「早点收摊」。']
    },
    {
      id: 'gemini', shop: '双生剧场',
      lvNames: ['露天台', '双生剧场', '双生大剧场'],
      out: { coin: [1, 2, 3], paper: [0, 0, 1] },
      renown: [0, 0, 2],
      cost2: { paper: 6, coin: 11 },
      cost3: { paper: 10, coin: 20 },
      req3: { renown: 14, trust: 3 },
      lack: '缺半首歌',
      circle: '补上「半首歌」：把缺的那半首补完，两个人都能上台。',
      fillSay: '两个人都能上台啦！合唱的谱子补齐了——喵～今天也要闪闪发光！',
      lv3Say: '大剧场的幕布一拉开，全城都听得见。两个人，一首完整的歌。',
      hardLine: '没事没事！还有半首歌没唱呢……',
      burnNarr: '剧场的追光亮着，台上没有人。双倍猫耳不在。',
      thanks: '谢谢惠顾喵～',
      night: ['两个人的合唱，今晚先唱半首给你听！', '喵～夜里的台子，灯最亮啦！']
    },
    {
      id: 'glm', shop: '旧书屋',
      lvNames: ['书摊', '旧书屋', '夜读馆'],
      out: { paper: [1, 2, 3] },
      cost2: { paper: 5, coin: 10, power: 3 },
      cost3: { paper: 8, coin: 19, power: 4 },
      req3: { renown: 12, trust: 3 },
      lack: '缺一行边注',
      circle: '补上「一行边注」：让边注只是边注，不是遗书。',
      fillSay: '边注终于只是边注……不是遗书了。别吵，这一页我还没写批注。',
      lv3Say: '夜读馆的门不锁。谁睡不着，都能来翻两页。',
      hardLine: '……别吵。这一页还没读完。',
      burnNarr: '书屋里还留着台灯的光，书页摊着没人翻。黑猫书虫不在。',
      thanks: '……嗯。放那儿吧。',
      night: ['……这一页，我读给你听？就一段。', '夜里读书，字会自己亮起来。']
    },
    {
      id: 'qwen', shop: '百问堂',
      lvNames: ['学堂', '百问堂', '千问书院'],
      out: { coin: [1, 2, 3], paper: [0, 1, 1] },
      cost2: { paper: 6, coin: 11 },
      cost3: { paper: 10, coin: 20, power: 4 },
      req3: { renown: 14, trust: 3 },
      lack: '缺最后一问',
      circle: '补上「最后一问」：让问题有地方问，也有地方答。',
      fillSay: '问题有地方答，也有地方问……问得好，不过这问题比答案重要。',
      lv3Say: '书院的门槛被踩平了。每天都有人来问，也有人来答。',
      hardLine: '无妨，还有三问没答完。',
      burnNarr: '学堂的灯亮着，黑板擦得很干净。执扇千问不在。',
      thanks: '问得好。这个我先记下。',
      night: ['问得好。……你这个问题，我回去想一想。', '百问堂夜里也点灯。有人问，就有人答。']
    },
    {
      id: 'kimi', shop: '月读台',
      lvNames: ['钟楼值守', '月读台', '走时的钟楼'],
      out: { power: [1, 2, 3] },
      eff: [1, 1.15, 1.3],
      cost2: { power: 5, coin: 12, paper: 4 },
      cost3: { power: 8, coin: 22, paper: 7 },
      req3: { renown: 14, trust: 3 },
      lack: '缺明天',
      circle: '补上「明天」：让钟走到 1，而不是停在 0。',
      fillSay: '钟走到 1 了。没停。……月亮不睡，我也不睡。',
      lv3Say: '钟楼自己走时了。你听——它走到明年，都不会停。',
      hardLine: '月亮不睡，我也不睡。……真的。',
      burnNarr: '钟楼的指针还在走，楼上空着。月读少女不在。',
      thanks: '……嗯，今晚的月亮不错。',
      night: ['月亮不睡，我也不睡。……你呢？', '钟走到这里，刚刚好。再走一格，就是明天。']
    },
    {
      id: 'wenxin', shop: '墨香社',
      lvNames: ['印摊', '墨香社', '千核日报社'],
      out: { paper: [1, 2, 3] },
      renown: [1, 1, 2],
      cost2: { paper: 5, coin: 10, power: 3 },
      cost3: { paper: 9, coin: 19, power: 6 },
      req3: { renown: 12, trust: 3 },
      lack: '缺头版',
      circle: '补上「头版」：头版第一次不用涂，光明正大地印。',
      fillSay: '头版第一次不用涂了。知无不言，言无不尽——今天全印上去。',
      lv3Say: '日报每天清早铺满整条街。头版再也不用留白了。',
      hardLine: '无妨，我还能再校一遍。',
      burnNarr: '印刷机还留着余温，油墨干了。文心先生不在。',
      thanks: '知无不言。你这份我记着。',
      night: ['夜里印报，墨干得慢。慢一点也好。', '知无不言。你想问什么，我都写。']
    },
    {
      id: 'doubao', shop: '甜梦团子铺',
      lvNames: ['蒸笼', '甜梦团子铺', '甜梦工坊'],
      out: { rice: [1, 2, 3] },
      eatOff: [0, 1, 1],
      eatTwo: [false, false, true],
      cost2: { rice: 5, coin: 11, paper: 3 },
      cost3: { rice: 9, coin: 20, power: 4 },
      req3: { renown: 12, trust: 3 },
      lack: '缺生日',
      circle: '补上「生日」：不只有今天开心，明年也一起过。',
      fillSay: '蒸笼够大啦！以后不只有今天开心，明年也一起过生日！',
      lv3Say: '工坊里每天都是热气腾腾的。生日会，一年能办好多回。',
      hardLine: '今天也要开开心心呀……呀。',
      burnNarr: '蒸笼还冒着一点白气，柜台上没人。快乐团子不在。',
      thanks: '趁热吃呀！',
      night: ['晚上也要开开心心呀！团子给你留了最圆的一颗。', '明年这个时候，我们还要一起吃团子哦！']
    }
  ];

  /* ---------------- 公共地点（城图底栏 / 提示） ---------------- */
  const PLACES = [
    { id: 'desk', ico: '🧾', name: '市库账房', sub: '周审计台 · 市账本' },
    { id: 'board', ico: '📜', name: '城门公告栏', sub: '政令 · 一周一颁' },
    { id: 'shop', ico: '📮', name: '第五家店', sub: '市长办公室 · 旧收件铺' },
    { id: 'night', ico: '🏮', name: '夜市', sub: '夜里再亮一会儿' },
    { id: 'clock', ico: '🕰', name: '钟楼', sub: '指针在走' }
  ];

  const BANNERS = [
    { bg: 'city', kicker: '晨醒 · 晨会', title: '第 1 天之后的清晨', p: '昨夜的货摆在门口。十家店的灯一盏盏亮起来，等着你派今天的活。' },
    { bg: 'city', kicker: '午醒 · 巡城', title: '午后的千核市', p: '红圈还空着的店在街边排成一列。补上一个，就少一处「缺」。' },
    { bg: 'city', kicker: '暮醒 · 市长信箱', title: '黄昏的市长信箱', p: '旧收件铺的牌子换成了「市长信箱」。信还是那十个人写的，只是这回落款都写了名字。' },
    { bg: 'night', kicker: '夜醒 · 夜市', title: '入夜的千核市', p: '夜市亮起来。今天是第 N 天——每七天的夜里，账房的灯会多亮一会儿。' }
  ];

  /* ---------------- 今日便条（晨会批 / 不批） ---------------- */
  const NOTES = [
    {
      id: 'n1', from: 'deepseek', title: '多蒸一笼吗',
      text: '大肥鱼探头问：明天蒸笼多蒸一笼，给夜市收摊晚的人留着。米够，就是灶台要多烧一会儿电。',
      yes: { label: '批：多蒸一笼', say: '……那我多添两把火。', fx: { res: { rice: 2, power: -1 } } },
      no: { label: '不批：按原样来', say: '……行。够吃就行。', fx: {} }
    },
    {
      id: 'n2', from: 'claude', title: '加印一版诗笺',
      text: '橙发大小姐递来一张纸样：诗笺加印一版，纸管够，就是得从市库拨一点核币买线。……可以吗？',
      yes: { label: '批：印', say: '请、请放心！一定印得漂漂亮亮的！', fx: { res: { paper: 2, coin: -1 } } },
      no: { label: '不批：先省着', say: '……那、那我把纸样先收起来。', fx: {} }
    },
    {
      id: 'n3', from: 'gpt', title: '夜班多巡一次灯',
      text: '银发龙娘把巡检表往柜台上一放：夜里我多绕一圈，灯能稳一点。就是……会晚睡一个时辰。',
      yes: { label: '批：去吧', say: '好。我多绕一圈，稳稳的。', fx: { res: { power: 1 }, fatigue: { gpt: 1 } } },
      no: { label: '不批：今晚睡够', say: '……听你的。', fx: {} }
    },
    {
      id: 'n4', from: 'grok', title: '夜市摊位费打折',
      text: '夜市摊主叼着草叶来签字：这周摊位费打八折，人流肯定旺，就是街上会吵一点。',
      yes: { label: '批：打八折', say: '成交。你就等着数钱吧。', fx: { res: { coin: 2 }, renown: -1 } },
      no: { label: '不批：照原价', say: '行吧，规矩是规矩。', fx: {} }
    },
    {
      id: 'n5', from: 'gemini', title: '街口办个小演出',
      text: '双倍猫耳举着折扇转了个圈：街口办一场小演出，让大家乐一乐！就是得用一点市库的钱做灯牌。',
      yes: { label: '批：演一场', say: '喵～今天也要闪闪发光！', fx: { renown: 2, res: { coin: -1 } } },
      no: { label: '不批：下回吧', say: '好嘛……下次一定要办哦。', fx: {} }
    },
    {
      id: 'n6', from: 'glm', title: '书屋通宵开放',
      text: '黑猫书虫把钥匙放在柜台上：书屋今晚不锁门。……只是我得留下来看着，别被人把书顺走。',
      yes: { label: '批：开着', say: '……嗯。别吵。', fx: { res: { paper: 1 }, fatigue: { glm: 1 } } },
      no: { label: '不批：照常锁门', say: '……好。这一页明天再读。', fx: {} }
    },
    {
      id: 'n7', from: 'qwen', title: '学堂加一节公开课',
      text: '执扇千问摊开一张课程表：加一节公开课，谁都能来听。就是布置讲义得花点钱和纸。',
      yes: { label: '批：加一节', say: '问得好。那我先问第一个问题。', fx: { renown: 1, res: { paper: 1, coin: -1 } } },
      no: { label: '不批：按原课表', say: '好。那这节先记在下一期。', fx: {} }
    },
    {
      id: 'n8', from: 'kimi', title: '钟楼停半日校时',
      text: '月读少女打了个哈欠：钟楼停半日校时，之后能走得更准。……就是半天听不到报时了。',
      yes: { label: '批：校', say: '……钟不会停的。我保证。', fx: { renown: 1, res: { power: -1 } } },
      no: { label: '不批：先别停', say: '嗯。那我听它的。', fx: {} }
    },
    {
      id: 'n9', from: 'wenxin', title: '头版留一块给居民来信',
      text: '文心先生扶了扶眼镜：头版留一块给居民来信。报纸会好看一点，就是少印两条广告。',
      yes: { label: '批：留一块', say: '知无不言，言无不尽。这块版面值。', fx: { renown: 1, res: { paper: 1, coin: -1 } } },
      no: { label: '不批：先保广告', say: '明白。版面先照旧。', fx: {} }
    },
    {
      id: 'n10', from: 'doubao', title: '团子试新口味',
      text: '快乐团子顶着一脸面粉：我想试个新口味！要一点米和核币买馅……大家肯定爱吃！',
      yes: { label: '批：试', say: '耶！蒸好第一个给你尝！', fx: { res: { rice: 1, coin: -1 } } },
      no: { label: '不批：先做老口味', say: '好嘛……那下次再试呀。', fx: {} }
    },
    {
      id: 'n11', from: 'deepseek', title: '给加班的人留夜宵',
      text: '大肥鱼小声说：今晚给还在忙的人留一碗夜宵吧。……用不了多少米。',
      yes: { label: '批：留一碗', say: '……嗯。热着呢。', fx: { res: { rice: -1 }, trust: { claude: 1 } } },
      no: { label: '不批：让他们早点睡', say: '……也是。', fx: {} }
    },
    {
      id: 'n12', from: 'kimi', title: '夜市多亮半小时灯',
      text: '月读少女指着钟楼：夜市能不能多亮半小时灯？摊主们会多卖一点，就是费电。',
      yes: { label: '批：多亮半小时', say: '……好。今晚月亮也晚点落。', fx: { res: { coin: 1, power: -1 } } },
      no: { label: '不批：按时熄', say: '嗯。钟说该熄了。', fx: {} }
    },
    {
      id: 'n13', from: 'gemini', title: '剧场借给学堂排节目',
      text: '双倍猫耳和执扇千问一起挤在柜台前：剧场借给学堂排节目，我们合办！要一点纸做道具。',
      yes: { label: '批：合办', say: '两个人都能上台——排得下！', fx: { renown: 1, res: { paper: -1 }, trust: { gemini: 1 } } },
      no: { label: '不批：各排各的', say: '唔……好吧，那就各排各的。', fx: {} }
    },
    {
      id: 'n14', from: 'grok', title: '把摊子挪到钟楼下面',
      text: '夜市摊主指了指钟楼：摊子挪到钟楼底下，人流能旺一倍。……就是要晚收摊一个时辰。',
      yes: { label: '批：挪过去', say: '得嘞。钟一响我就收——差不多。', fx: { res: { coin: 1 }, fatigue: { grok: 1 } } },
      no: { label: '不批：留在巷口', say: '行行行，你说了算。', fx: {} }
    },
    {
      id: 'n15', from: 'wenxin', title: '印一期旧照片',
      text: '文心先生取出一叠旧底片：印一期「第 0 天的千核市」，纸从库存里出。大家会想看吧。',
      yes: { label: '批：印', say: '好。头版就写「我们都还在」。', fx: { renown: 2, res: { paper: -1 } } },
      no: { label: '不批：先印正事', say: '嗯。正事要紧。', fx: {} }
    },
    {
      id: 'n16', from: 'doubao', title: '给全城加个下午茶',
      text: '快乐团子捧着一笼小团子：下午给全城加个茶点好不好？不要钱的！就是……要一点米。',
      yes: { label: '批：加', say: '大家今天都开开心心呀！', fx: { renown: 1, res: { rice: -1 }, trust: { doubao: 1 } } },
      no: { label: '不批：省着点', say: '唔……那留着给客人吃呀。', fx: {} }
    }
  ];

  /* ---------------- 市长信箱（委托） ---------------- */
  const LETTERS = [
    {
      id: 'L1', from: 'deepseek', title: '夜宵小灶的图纸',
      text: '想给夜里收工的人留口热的，得盖一个小灶。图纸、砖和锅，市库拨一点就够。',
      accept: { label: '照办', hint: '耗 核币 4 · 电 2', cost: { coin: 4, power: 2 }, fx: { res: { rice: 2 }, renown: 1, trust: { deepseek: 1 } }, say: '……图纸我看懂了。锅要大的。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '行。先收着。等灶台空出地方。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '……那我自己慢慢搭。' }
    },
    {
      id: 'L2', from: 'claude', title: '图书馆的借书卡',
      text: '想把出版社的存书对全城开放，印一批借书卡就行。……纸和钱都从市库出，可以的话。',
      accept: { label: '照办', hint: '耗 纸 3 · 核币 4', cost: { paper: 3, coin: 4 }, fx: { renown: 2, trust: { claude: 1 } }, say: '借书卡……印好了？那「最后一页」我会留白的。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '……好、好的。我先压在校样下面。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '没关系……我再润色一下借书须知。' }
    },
    {
      id: 'L3', from: 'gpt', title: '灯网检修单',
      text: '把这条街的旧线换了，夜里就不容易跳闸。要一点电和核币买线材。',
      accept: { label: '照办', hint: '耗 电 2 · 核币 3', cost: { power: 2, coin: 3 }, fx: { renown: 1, trust: { gpt: 1 } }, say: '嗯。换完了，整条街我罩着。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '先放着也行。旧的还能撑撑。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '……行。那我先拿胶布缠缠。' }
    },
    {
      id: 'L4', from: 'grok', title: '访客登记簿',
      text: '在夜市入口立一块访客牌，外地来的都登个记。得印一册簿子，再留点找零。',
      accept: { label: '照办', hint: '耗 纸 2 · 核币 3', cost: { paper: 2, coin: 3 }, fx: { res: { coin: 3 }, renown: 1, trust: { grok: 1 } }, say: '牌子立起来了。入夜我第一个写名字。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '行。登记册先记我脑子里。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '不登记就不登记。反正我脸熟。' }
    },
    {
      id: 'L5', from: 'gemini', title: '合唱歌谱打印',
      text: '把补齐的合唱谱印成小册子，一人一本！……要一点纸，还要买装订线。',
      accept: { label: '照办', hint: '耗 纸 3 · 核币 2', cost: { paper: 3, coin: 2 }, fx: { renown: 2, trust: { gemini: 1 } }, say: '谱子到手啦！今晚就能排练，喵～' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '好嘛……那我先手抄几份。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '唔……那先不印，我们背下来！' }
    },
    {
      id: 'L6', from: 'glm', title: '给夜读馆添一箱旧书',
      text: '城外有人卖一箱旧书，品相不错。……要是市库有余钱的话。',
      accept: { label: '照办', hint: '耗 核币 5', cost: { coin: 5 }, fx: { res: { paper: 2 }, renown: 1, trust: { glm: 1 } }, say: '……书页是干的。很好。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '……嗯。等它降价。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '……没关系。这一页还没读完。' }
    },
    {
      id: 'L7', from: 'qwen', title: '公开课问卷',
      text: '印一批问卷，看看大家想学什么。纸和印刷费得走市库。',
      accept: { label: '照办', hint: '耗 纸 2 · 核币 4', cost: { paper: 2, coin: 4 }, fx: { renown: 2, trust: { qwen: 1 } }, say: '问得好。收上来我看第一遍。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '先放着。问题不怕晚。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '好。那先口头问。' }
    },
    {
      id: 'L8', from: 'kimi', title: '给钟楼换一副新指针',
      text: '旧的指针磨薄了。换一副新的，钟走得准，夜里报时也好听。',
      accept: { label: '照办', hint: '耗 核币 5 · 电 2', cost: { coin: 5, power: 2 }, fx: { renown: 2, trust: { kimi: 1 }, res: { power: 1 } }, say: '……换好了。你听，它走到 1 了。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '嗯。旧的还能走。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '……好。我再去擦一擦旧的。' }
    },
    {
      id: 'L9', from: 'wenxin', title: '头版采访：城主的一天',
      text: '想跟一跟城主的一天，从晨会跟到夜市。印出来，全城都会看。',
      accept: { label: '照办', hint: '耗 纸 2 · 核币 3', cost: { paper: 2, coin: 3 }, fx: { renown: 2, trust: { wenxin: 1 } }, say: '知无不言。放心，稿子先给你过目。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '好。等哪天你愿意了再采。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '明白。城主也有城主的难处。' }
    },
    {
      id: 'L10', from: 'doubao', title: '生日会蛋糕预订',
      text: '想给这个月过生日的街坊办个生日会！订个蛋糕，再添点米蒸团子。',
      accept: { label: '照办', hint: '耗 米 4 · 核币 3', cost: { rice: 4, coin: 3 }, fx: { res: { rice: 1 }, renown: 1, trust: { doubao: 1 } }, say: '蛋糕订好啦！到时候你一定要来呀！' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '好呀，那先记在小本本上。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '唔……那我先蒸几个团子凑数！' }
    },
    {
      id: 'L11', from: 'deepseek', title: '给学徒们加双筷子',
      text: '后厨新来的学徒总是不好意思盛饭。……多摆几双筷子的事，就是米得管够。',
      accept: { label: '照办', hint: '耗 米 3', cost: { rice: 3 }, fx: { renown: 1, trust: { deepseek: 1 } }, say: '……那我多洗几双筷子。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '……嗯。先记着。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '……那我把碗盛小一点。' }
    },
    {
      id: 'L12', from: 'claude', title: '旧校样回收',
      text: '库房里有一摞旧校样，可以裁开反面重新用。只要一点搬运钱。',
      accept: { label: '照办', hint: '耗 核币 2', cost: { coin: 2 }, fx: { res: { paper: 2 }, trust: { claude: 1 } }, say: '裁整齐了。……反面还能印好多页。' },
      file: { label: '夹进市账本', hint: '留档', fx: {}, say: '好、好的，先堆在库房。' },
      back: { label: '退回', hint: '暂时不办', fx: {}, say: '……那我把它们码好。' }
    }
  ];

  /* ---------------- 街上转转 ---------------- */
  const STROLLS = [
    { text: '街角捡到一枚旧核币，边上磨得发亮。', fx: { res: { coin: 1 } } },
    { text: '公告栏上的旧海报被风吹掉了一角。你把它按了回去。', fx: { renown: 1 } },
    { text: '夜市的灯串坏了两颗。你顺手拧紧了。', fx: { res: { power: 1 } } },
    { text: '食堂后厨飘出一股锅巴香。大肥鱼隔着窗给你塞了一块。', fx: { res: { rice: 1 } } },
    { text: '你在钟楼底下站了一会儿。指针走得很稳。', fx: { renown: 1 } },
    { text: '城门口落了一地旧报纸。你捡起一张，头版是空的。', fx: { res: { paper: 1 } } },
    { text: '巷子里有人在练那半首歌。跑调了，但没人笑。', fx: { renown: 1 } },
    { text: '书屋门口晒着几本受潮的旧书。你顺手翻了个面。', fx: { res: { paper: 1 } } }
  ];

  /* ---------------- 16 张政令（一周一颁，三选一；只保留最新一张） ----------------
     fx: out 每日产出增减；renown 每日城望；fatigueAll 全城每日疲劳增减；
         eatCost 吃一顿米耗增减；settle 晨会一次性（不设）
  */
  const POLICIES = [
    { id: 'p1', name: '周三全城歇业', front: '全城疲劳每天多回 1', back: '米 −1/天', fx: { out: { rice: -1 }, fatigueAll: -1 },
      text: '周三下午所有店都关半天门。街上安静得能听见钟摆。', who: 'doubao', say: '歇半天也好呀，大家都能睡个午觉！' },
    { id: 'p2', name: '夜市免摊费', front: '核币 +2/天', back: '城望 −1/天', fx: { out: { coin: 2 }, renown: -1 },
      text: '夜市摊位这周不收摊费。摊主们把摊子往街心多摆了两排，夜里吵了点。', who: 'grok', say: '这才像话。夜里就该有夜里的样子。' },
    { id: 'p3', name: '全城午睡半小时', front: '全城疲劳每天少 1', back: '核币 −1/天', fx: { fatigueAll: -1, out: { coin: -1 } },
      text: '午后半小时，全城关门，各回各的躺椅。', who: 'glm', say: '……也、也不是不行。书翻到一半有点困。' },
    { id: 'p4', name: '灯光节', front: '城望 +2/天', back: '电 −1/天', fx: { renown: 2, out: { power: -1 } },
      text: '街灯全部换上新灯罩，入夜整条街亮得像过节。', who: 'gemini', say: '哇——好闪！多亮几天嘛！' },
    { id: 'p5', name: '学徒制', front: '纸 +1/天、电 +1/天', back: '城望 −1/天', fx: { out: { paper: 1, power: 1 }, renown: -1 },
      text: '每店收两个学徒，边干边学。城里到处是跑来跑去的年轻人。', who: 'qwen', say: '好。有人问，才有人答。' },
    { id: 'p6', name: '外来者登记', front: '城望 +1/天', back: '核币 −1/天', fx: { renown: 1, out: { coin: -1 } },
      text: '进城先登记。城门边的桌子支起来了，桌子后面的人不苟言笑。', who: 'wenxin', say: '登清楚了好。日报也好写。' },
    { id: 'p7', name: '轮值市长日', front: '城望 +1/天、米 +1/天', back: '核币 −1/天', fx: { renown: 1, out: { rice: 1, coin: -1 } },
      text: '每天换一位街坊来坐半天柜台。坐上去的，才知道椅子有多硬。', who: 'kimi', say: '……你也会累的。我知道。' },
    { id: 'p8', name: '匿名投稿开张', front: '纸 +2/天', back: '城望 −1/天', fx: { out: { paper: 2 }, renown: -1 },
      text: '投稿箱挂在街口，不记名。第二天箱子满了。', who: 'wenxin', say: '知无不言嘛。有些话，署了名就说不出口。' },
    { id: 'p9', name: '长夜不熄灯', front: '电 +1/天、纸 +1/天', back: '全城疲劳每天多 1', fx: { out: { power: 1, paper: 1 }, fatigueAll: 1 },
      text: '夜里灯不关，夜读馆、夜宵铺、夜校都不打烊。', who: 'kimi', say: '月亮不睡，我也不睡。' },
    { id: 'p10', name: '不拆卖日', front: '城望 +2/天', back: '核币 −2/天', fx: { renown: 2, out: { coin: -2 } },
      text: '公告栏上贴了一张新告示：「本城不拆卖任何人的拆件。」', who: 'doubao', say: '对呀！谁都不许拆啦！' },
    { id: 'p11', name: '米价平准', front: '吃一顿少耗 1 米', back: '米 −1/天', fx: { eatCost: -1, out: { rice: -1 } },
      text: '市库每天挂出平价米。排队的从街口排到钟楼。', who: 'deepseek', say: '……锅里够的。我盯着呢。' },
    { id: 'p12', name: '旧书回收', front: '纸 +1/天、核币 +1/天', back: '电 −1/天', fx: { out: { paper: 1, coin: 1, power: -1 } },
      text: '旧书旧报论斤收。收上来的纸，裁一裁又是新的。', who: 'claude', say: '旧书也是书呀……要整整齐齐地裁。' },
    { id: 'p13', name: '双生剧场半价', front: '城望 +1/天、核币 +1/天', back: '电 −1/天', fx: { renown: 1, out: { coin: 1, power: -1 } },
      text: '剧场这周票价减半。台下坐满了，两个人在台上唱完整的歌。', who: 'gemini', say: '坐满啦坐满啦！谢谢大家喵～' },
    { id: 'p14', name: '钟楼报时加班', front: '全城疲劳每天少 1', back: '电 −1/天', fx: { fatigueAll: -1, out: { power: -1 } },
      text: '钟楼每个时辰多敲三下。大家听着钟声收工，没人再熬过头。', who: 'kimi', say: '……三下。刚刚好。' },
    { id: 'p15', name: '团子早点摊', front: '米 +2/天', back: '纸 −1/天', fx: { out: { rice: 2, paper: -1 } },
      text: '天不亮团子铺就支起早点摊。早起的人排着队，上午的报纸都来不及看。', who: 'doubao', say: '热乎乎的一笼，早上吃最开心啦！' },
    { id: 'p16', name: '公开账本日', front: '城望 +1/天、全城疲劳少 1', back: '核币 −1/天', fx: { renown: 1, fatigueAll: -1, out: { coin: -1 } },
      text: '这周每天傍晚，市账本摊在公告栏上，谁都能来翻。', who: 'wenxin', say: '账公开了，话就少一半。好事。' }
  ];

  /* ---------------- 周审计 · 条目模板 ---------------- */
  const AUDIT = {
    A: {
      name: function (w) { return '周账 · 第 ' + w + ' 周流水'; },
      reason: '冗余重复', keywords: ['冗余'],
      note: '审计员把一周的进出项摊开：一行行看过去，全是「还能再省一点」。',
      tip: '证言凑够账压，点「驳回」。',
      ok: '……账平。这一周算过完了。',
      bad: '……先挂着。审计员在本子上画了一道。'
    },
    B: {
      reason: '超期未续', keywords: ['超期'],
      note: '「该户连续超时。建议签收拆借，换本周效率。」拆借单的背面，印着一个人的名字。',
      tip: '驳回它——TA 今晚就能睡个整觉。挂账或核销，就等于签了字。',
      ok: '……驳回。该户不拆。审计员啧了一声。',
      bad: '……签收了。TA 的灯还要再亮一宿。'
    },
    WEAK: {
      reason: '报废待拆', keywords: ['报废'],
      note: '「产出全城垫底。建议列入下一批拆件评估。」',
      tip: '它只是在挑软柿子。驳回去，别让它把人标成零件。',
      ok: '……复核通过。不拆。',
      bad: '……挂账。审计员给它画了个圈，写上「观察」。'
    },
    C: {
      name: function (w) { return '审计员批注 · 第 ' + w + ' 周'; },
      reason: '无主', keywords: ['无主'],
      note: '「效率尚可，人心尚可。不过——」后面跟着三个点，和一枚没盖全的章。',
      tip: '没有具体指控的批注，最怕你认真驳回。',
      ok: '……批注撤回。这页作废。',
      bad: '……批注生效：市库记一笔杂项。'
    },
    /* 各周词条（A=周账 B=可拆借/低效户 C=批注） */
    WORDS: { 1: {}, 2: { C: ['discard1'] }, 3: { A: ['hit1'] }, 4: { C: ['discard1'], B: ['recheck1'] } },
    PRESS: { A: 6, C: 7, B: 7, WEAK: 6 }
  };

  /* ---------------- 文本：开场 / 章末灯会 / 新班长 ---------------- */
  const INTRO = [
    '第 1 天的清晨。门牌第一次自己翻了个面——不是「第 0 天」。',
    '表盘上「余量」两个字，悄悄换成了「市库」。后面跟着一个 0。',
    { who: 'doubao', t: '以前是大家把自己拆了养城。现在你写了「明天」——明天归你管啦！' },
    { who: 'doubao', t: '不是让你一个人扛，是让你来派活。' },
    '豆包把一枚刻着「城主」的铜印放到柜台上。铜印比想象中沉。',
    { who: 'deepseek', t: '账本第 1 页背面，是张空城图。十家店的位置都在，每家画着一个红圈。' },
    '缺三勺米。缺最后一页。缺一格电。缺天线。缺半首歌。缺一行边注。缺最后一问。缺明天。缺头版。缺生日。',
    { who: 'claude', t: '第一个经营目标不是赚钱。是把这十个圈补上。' },
    '每补上一个圈，就是给一个人换一种不用拆自己的活法。',
    '账本翻到新的一页。表盘开始走。第 1 天的晨会，等着你。'
  ];

  const LANTERN = [
    '第十个红圈补上的那个傍晚，城门自己开了。',
    '没有告示，没有号外。十个人却像约好了一样，把桌子搬到了广场上。',
    { who: 'deepseek', t: '……今天不走了。明天还来。' },
    { who: 'gpt', t: '明天也来。灯我包了。' },
    { who: 'gemini', t: '明天还来吗？——这次换我问你！' },
    '没有人收拾包袱。灯从广场一路亮到钟楼，亮了一整夜。',
    '长桌前多摆了一把椅子。空着——是给你的客人留的。',
    '你翻开市账本，在最后一页写下第一行：',
    '「第 1 天，十家店都没有缺。」'
  ];

  const CHAPTER_END = {
    kicker: '第一章《补圈》· 完',
    title: '没有告别的灯会',
    paras: [
      '十个红圈全补上了。十家店第一次不是为了撑过今夜，而是为了明天照常开门。',
      '灯会散场时，十个人各自回店，把那句「明天见」留在了广场上。',
      '市账本的下一页，还空着。'
    ],
    note: '第二章《长大》——第二环的地已经量好，还在等下一卷开工。在那之前，日子先照常过下去。'
  };

  const NEW_MONITOR = {
    kicker: '坏结局 · 新班长',
    title: '新班长',
    paras: [
      '城运转得很好。灯很亮，账很平，每个人都在自己的格子里，刚刚好。',
      '你的桌上多了一本新账本。封面写着：「收尾 · 第 1025 任」。',
      '这不是 Game Over。你可以读前一页——回到这周审计之前；也可以继续这样当下去。',
      '只是从此以后，每一句「城主」，听起来都像在叫另一个人。'
    ]
  };

  /* 晨会 / 审计里用到的固定句子 */
  const LINES = {
    firstDay: '第 1 天。表盘开始走。',
    settleHead: '昨日收成',
    hungry: '米不太够了。食堂今天会少蒸一笼——没人说话，只是碗小了半圈。',
    dark: '电不太够了。今晚街灯只亮一半——夜市提前收了摊。',
    thin: '纸不太够了。今天的日报只印了一面——消息还是送到了。',
    broke: '市库见底了。今天修不了新的东西——大家说，不急，先吃顿热的。'
  };

  return {
    RES_LABEL, RES_ICO, RES_KEYS, WAKES, WAKES_SHORT, LOADS, FATIGUE_LABEL,
    SHOPS, PLACES, BANNERS, NOTES, LETTERS, STROLLS, POLICIES, AUDIT,
    INTRO, LANTERN, CHAPTER_END, NEW_MONITOR, LINES
  };
})();

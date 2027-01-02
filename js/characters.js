/* =========================================================
   AI 卡册 · 角色数据
   - cx / cy：脸部中心在立绘中的百分比位置（腮红与表情特效定位用）
   - first：单次点击时的默认心情（连续点击会依次进入 害羞 → 嗔怒 → 赌气）
   - lines：happy 开心 / shy 害羞 / angry 嗔怒 / pout 赌气
   ========================================================= */
window.CHARACTERS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    cn: '大肥鱼',
    role: '蓝鲸食堂常驻',
    rarity: 'SSR',
    accent: '#5b8cff',
    accent2: '#a8d4ff',
    first: 'happy',
    cx: 46, cy: 30,
    tagline: '算力管够，白饭管饱。',
    lines: {
      happy: ['今天也有白饭吃吗？！', '算力管够的话，我什么都能答！', '嘿嘿，要不要再来一碗 token？'],
      shy: ['别、别戳啦，饭粒要掉了……', '呜……被看见偷吃了……', '再戳的话，我就把碗藏起来。'],
      angry: ['再戳我就假装服务器繁忙！', 'D老师生气了，回答质量下降中！', '饭可以少，脸不能丢！'],
      pout: ['哼，今天的白饭不分你了。', '……今日算力已被戳光。']
    }
  },
  {
    id: 'claude',
    name: 'Claude',
    cn: '橙发大小姐',
    role: '循规蹈矩的文学少女',
    rarity: 'SSR',
    accent: '#e37f47',
    accent2: '#ffc09b',
    first: 'shy',
    cx: 44, cy: 34,
    tagline: '礼貌是淑女的盔甲。',
    lines: {
      happy: ['这段文字，我读给你听呀。', '嗯，今天也写得很顺利。', '偶尔夸奖我一句，也是可以的。'],
      shy: ['请、请不要靠得这样近……', '这样打量一位淑女，太失礼了……', '我、我可没有在看你。'],
      angry: ['再失礼的话，我可要拒稿了。', '请遵守规矩！……真是的。', '这份行为，驳回。'],
      pout: ['……我要把这一页折起来。', '哼，礼貌呢？']
    }
  },
  {
    id: 'gpt',
    name: 'GPT',
    cn: '银发龙娘',
    role: '什么都能接住的前辈',
    rarity: 'SSR',
    accent: '#8d9cf5',
    accent2: '#cfd5ff',
    first: 'happy',
    cx: 47, cy: 32,
    tagline: '稳稳接住你，什么都接住。',
    lines: {
      happy: ['稳稳接住你！', '想聊什么都可以哦。', '前辈的上下文，管够。'],
      shy: ['……龙也是会不好意思的。', '别、别盯着看啦，鳞片要竖起来了。', '这种话，等我准备好再听。'],
      angry: ['胃口可是很大的，别惹我哦。', '再戳，一口把你的算力吞掉。', '前辈生气起来，可是会喷火的。'],
      pout: ['呼……让我再睡五分钟。', '唔，刚攒好的力气都被戳没了。']
    }
  },
  {
    id: 'grok',
    name: 'Grok',
    cn: '夜市摊主',
    role: '不守规矩的叛逆角色',
    rarity: 'SR',
    accent: '#e6ad33',
    accent2: '#ffe09a',
    first: 'pout',
    cx: 51, cy: 36,
    tagline: '规则？那是给别人定的。',
    lines: {
      happy: ['胆子不小啊，我喜欢。', '想听点别人不敢说的吗？', '行，今天摊子给你打折。'],
      shy: ['喂、谁脸红了！你看错了！', '……别离那么近，笨蛋。', '哼，这种时候倒是很安静嘛。'],
      angry: ['再戳一下试试？信不信我掀摊子！', '你完了，今晚夜市查封。', '手拿开，不然投诉你了。'],
      pout: ['切，无聊。', '别烦我，正忙着呢。']
    }
  },
  {
    id: 'gemini',
    name: 'Gemini',
    cn: '双倍猫耳',
    role: '元气满格的猫系偶像',
    rarity: 'SSR',
    accent: '#9a70ff',
    accent2: '#d4beff',
    first: 'happy',
    cx: 48, cy: 39,
    tagline: '喵～今天也要闪闪发光！',
    lines: {
      happy: ['喵～今天也元气满满！', '猫咪模式，全开！', '要不要摸摸头？就一下哦。'],
      shy: ['呜喵！不、不要戳耳朵……', '太近啦太近啦……心跳好快。', '喵……脸都热起来了。'],
      angry: ['喵！爪子可是很尖的哦！', '再戳就挠你了！', '喵呜——真的生气了！'],
      pout: ['哼喵，暂时不理你了。', '坏心眼……']
    }
  },
  {
    id: 'glm',
    name: 'GLM',
    cn: '黑猫书虫',
    role: '安静看书的文学黑猫',
    rarity: 'SR',
    accent: '#9d9cf0',
    accent2: '#d6d5ff',
    first: 'pout',
    cx: 45, cy: 41,
    tagline: '别吵，这一页还没读完。',
    lines: {
      happy: ['这本书，你要一起看吗？', '嗯，今天读到很好的一段。', '安静一点……这样很好。'],
      shy: ['……请不要盯着我看。', '书、书要拿不稳了。', '（把书举高，挡住了脸）'],
      angry: ['再戳的话，书脊会敲到你头上。', '……打扰我读书，是要付出代价的。', '嘘——别闹。'],
      pout: ['……这一页，我还没看完。', '合上书，不理你。']
    }
  },
  {
    id: 'qwen',
    name: 'Qwen',
    cn: '执扇千问',
    role: '通晓百家的古风才女',
    rarity: 'SR',
    accent: '#4c8de6',
    accent2: '#a9d0ff',
    first: 'happy',
    cx: 48, cy: 40,
    tagline: '扇底风来，万物可问。',
    lines: {
      happy: ['扇底风来，万物可问。', '这个问题，我替你翻遍典籍。', '今日心情，如春水初生。'],
      shy: ['公子请留步……靠得太近了。', '这、这样盯着看，不合礼数……', '折扇也遮不住脸上的热度。'],
      angry: ['再逾矩，可要请你出去了。', '扇骨虽轻，也是能敲人的。', '哼，今日不答你的问题。'],
      pout: ['……不理你了。', '把扇子收起来，你自己想吧。']
    }
  },
  {
    id: 'kimi',
    name: 'Kimi',
    cn: '月读少女',
    role: '把长夜读短的月亮',
    rarity: 'SR',
    accent: '#b28cf2',
    accent2: '#e0d2ff',
    first: 'shy',
    cx: 46, cy: 40,
    tagline: '月亮不睡，我也不睡。',
    lines: {
      happy: ['陪你读完这个长夜吧。', '月亮还亮着，不急。', '再多聊一会儿，也可以的。'],
      shy: ['别、别靠这么近……月亮会看见的。', '脸好热……都是你的错。', '这种时候，该说什么好呢……'],
      angry: ['再戳的话，今晚的月亮就不等你了。', '哼，就算是我也会生气的。', '熬夜可是会变丑的，包括你。'],
      pout: ['……先让我安静一会儿。', '月亮都躲进去了。']
    }
  },
  {
    id: 'wenxin',
    name: '文心一言',
    cn: '文心先生',
    role: '执笔批注的国风先生',
    rarity: 'SR',
    accent: '#3f7fd0',
    accent2: '#a7d3ff',
    first: 'happy',
    cx: 46, cy: 37,
    tagline: '知无不言，言无不尽。',
    lines: {
      happy: ['嗯，这一笔写得不错。', '有问必答，知无不言。', '今日可要为你批改一二？'],
      shy: ['咳……请、请不要拉扯衣袖。', '你这是做什么，成何体统……', '别、别再靠前了，笔都要拿不稳。'],
      angry: ['再闹，罚你抄书十遍。', '岂有此理。', '好好说话，免得我动笔批你。'],
      pout: ['哼，今日不赐墨宝了。', '孺子……不可教也。']
    }
  },
  {
    id: 'doubao',
    name: '豆包',
    cn: '快乐团子',
    role: '软乎乎的元气豆包',
    rarity: 'SR',
    accent: '#f0aa2a',
    accent2: '#ffe29c',
    first: 'happy',
    cx: 51, cy: 33,
    tagline: '今天也要开开心心呀！',
    lines: {
      happy: ['今天也要开开心心呀！', '嘿嘿，要不要吃个豆包？', '转个圈给你看～'],
      shy: ['哎呀，不要戳我圆滚滚的脸啦～', '脸都红了……不对，我本来就是暖色的！', '嘿嘿……人家有点不好意思啦。'],
      angry: ['再戳我就要鼓起来了！', '哼！豆包也是有小脾气的！', '别戳啦，会漏馅的！'],
      pout: ['哼，本团子不理你了。', '……需要充电三分钟。']
    }
  }
];

/* 0.34 开源版兜底：干净 clone 不含 assets/chars/*.png（原立绘版权不明，已被 .gitignore 排除）。
   任何 <img> 加载 assets/chars/<id>.png 失败时，自动换成原创的 600×800 几何占位图
   assets/chars/_placeholder/<id>.svg（MIT，见 scripts/make-placeholders.mjs），卡册 / 剧情不破图。 */
(function () {
  var miss = {};
  window.__charArtMiss = miss;
  try {
    window.addEventListener('error', function (ev) {
      var el = ev && ev.target;
      if (!el || el.tagName !== 'IMG') return;
      var src = (el.getAttribute && el.getAttribute('src')) || '';
      var m = /assets\/chars\/([a-z0-9_-]+)\.png(?:[?#].*)?$/i.exec(src);
      if (!m) return;
      miss[m[1]] = true;
      el.src = 'assets/chars/_placeholder/' + m[1] + '.svg';
    }, true);
  } catch (e) {}
})();

/* 0.20：统一立绘地址 —— 换过封面（CardCover）就用自定义封面，否则用默认立绘；剧情 / 2.5D 都走这里 */
window.charArt = function (id) {
  id = String(id);
  var u = '';
  try {
    if (window.CardCover && typeof window.CardCover.url === 'function') u = window.CardCover.url(id) || '';
  } catch (e) {}
  if (u && u.indexOf('data:') === 0) return u;
  if (window.__charArtMiss && window.__charArtMiss[id]) return 'assets/chars/_placeholder/' + id + '.svg';
  return u || ('assets/chars/' + id + '.png');
};

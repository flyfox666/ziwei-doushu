import { searchClassics } from '../classics';
import { generateChart, type LunarMonthPolicy } from '../ziwei/algorithm';
import { BRANCHES, STEMS, STAR_DESCRIPTIONS } from '../ziwei/constants';
import { TOPIC_PALACE_NAME, type TopicKey } from '../ziwei/db-analysis';
import { STAR_IN_FUQI_GU, HEMING_METHODOLOGY } from '../ziwei/heming-knowledge';
import { detectPatterns } from '../ziwei/patterns';
import { getDaXianSiHua, getLiuNianSiHua } from '../ziwei/sihua';
import { getDaXianIndexForYear } from '../ziwei/yunxian-context';
import type { ZiweiChart } from '../ziwei/types';
import { readLocalReport } from './local-report';
import { ReadingError } from './reading-model';

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Rebuild from the corrected chart date and branch. Names, locations and raw clock
// inputs stay out of prompts, even when older clients send an entire chart.
export function rebuildChart(input: unknown): ZiweiChart {
  if (!isObject(input) || !isObject(input.birthInfo)) throw new ReadingError('缺少有效命盘。');
  const { year, month, day, hour, gender, leapMonthPolicy } = input.birthInfo;
  if (typeof year !== 'number' || year < 1850 || year > 2150 ||
      typeof month !== 'number' || typeof day !== 'number' || typeof hour !== 'number' ||
      (gender !== 'male' && gender !== 'female')) throw new ReadingError('命盘生辰格式有误。');
  try {
    return generateChart({ year, month, day, hour, gender }, { leapMonth: leapMonthPolicy as LunarMonthPolicy | undefined });
  } catch { throw new ReadingError('命盘中的日期、时辰或流派参数无效。'); }
}

export function readingSelection(raw: unknown, chart: ZiweiChart) {
  const input = isObject(raw) ? raw : {};
  const view = input.view === 'liunian' || input.view === 'daxian' ? input.view : 'mingpan';
  const year = typeof input.year === 'number' && Number.isInteger(input.year) && input.year >= 1800 && input.year <= 2300
    ? input.year : new Date().getFullYear();
  const topic = typeof input.topic === 'string' && Object.hasOwn(TOPIC_PALACE_NAME, input.topic) ? input.topic as TopicKey : 'overview';
  const palace = chart.palaces.find(p => p.name === input.palace || p.name + '宫' === input.palace)?.name;
  const star = chart.palaces.flatMap(p => p.stars).find(s => s.name === input.star)?.name;
  const siHua = ['禄', '权', '科', '忌'].find(s => s === input.siHua);
  const siHuaView = ['mingpan', 'daxian', 'liunian'].find(v => v === input.siHuaView);
  return { view, year, topic, palace, star, siHua, siHuaView };
}

type Selection = ReturnType<typeof readingSelection>;

async function chartEvidence(chart: ZiweiChart, selection: Selection, pair: boolean) {
  const requestedPalace = selection.palace || TOPIC_PALACE_NAME[selection.topic];
  const focus = chart.palaces.find(p => p.name.replace(/宫$/, '') === requestedPalace.replace(/宫$/, ''));
  const mainStar = selection.star || focus?.stars.find(s => s.type === 'major')?.name || focus?.borrowedStars?.[0];
  const dx = getDaXianIndexForYear(chart, selection.year);
  const patterns = detectPatterns(chart).slice(0, 4).map(p => ({ 格局: p.name, 条件: p.conditions?.required?.slice(0, 2), 文献: p.source }));
  const palaces = chart.palaces.map(p => ({
    宫: p.name, 干支: STEMS[p.stem] + BRANCHES[p.branch], 身宫: p.isShenGong || undefined,
    星: p.stars.map(s => s.name + (s.brightnessRaw || '') + (s.siHua ? '化' + s.siHua : '')).join('、'),
    借对宫主星: p.borrowedStars?.length ? p.borrowedStars : undefined,
  }));
  let reportExcerpt: string | undefined;
  try {
    const report = await readLocalReport(chart.birthInfo);
    if (report.available) reportExcerpt = report.version + ' 本命资料（主题 ' + selection.topic + '） ' + report.topics[selection.topic].slice(0, 860);
  } catch { /* An unreadable optional report must not prevent chart-based interpretation. */ }
  const classic = mainStar ? searchClassics(mainStar, 1)[0] : undefined;
  const spouse = chart.palaces.find(p => p.name.replace(/宫$/, '') === '夫妻');
  return {
    五行局: chart.wuxingJuName, 阴阳: chart.yinYangGender, 当前虚岁: chart.currentAge, 当前大限: chart.daXians[chart.currentDaXianIndex],
    十二宫: palaces, 引擎检出的格局: patterns,
    选定年份: selection.year, 对应大限: chart.daXians[dx], 大限四化: getDaXianSiHua(chart, dx, selection.year),
    流年四化: getLiuNianSiHua(selection.year),
    星义: mainStar && Object.hasOwn(STAR_DESCRIPTIONS, mainStar) ? { 星: mainStar, ...STAR_DESCRIPTIONS[mainStar] } : undefined,
    古籍摘录: classic && mainStar ? { 书: classic.bookTitle, 章: classic.chapterTitle, 段: classic.paragraphId,
      摘录: classic.text.slice(Math.max(0, classic.text.indexOf(mainStar) - 40), classic.text.indexOf(mainStar) + 85) } : undefined,
    公开数据集节选: reportExcerpt,
    合盘知识库: pair ? spouse?.stars.filter(s => s.type === 'major' && Object.hasOwn(STAR_IN_FUQI_GU, s.name)).map(s => ({
      星: s.name, 传统星义: STAR_IN_FUQI_GU[s.name].summary,
    })) : undefined,
  };
}

const relationshipTopics: Record<string, TopicKey> = { 感情: 'love', 合作: 'career', 亲子: 'children', 朋友: 'friends' };

export async function buildSystemPrompt(chart: ZiweiChart, context: unknown, other?: ZiweiChart, relation?: unknown) {
  const relationship = typeof relation === 'string' && Object.hasOwn(relationshipTopics, relation) ? relation : '感情';
  const selection = readingSelection(context, chart);
  if (other) selection.topic = relationshipTopics[relationship];
  const entries = await Promise.all([chart, ...(other ? [other] : [])].map(c => chartEvidence(c, selection, !!other)));
  const guidelines = [
    '用简体中文向普通读者解释传统紫微斗数。先回答当前问题，再用具体宫位、星曜、四化说明依据，最后给出可实际观察或沟通的建议。用 **【小标题】** 分段。',
    '以提供的排盘事实为准。区分本命、所选大限、所选流年，遇到缺失信息清楚说明。资料中的格局、古籍摘录、公开数据集分别注明来源。只引用给出的原句，不杜撰倪师引语。使用条件式表述，避免将命理判断写成确定的疾病、投资、寿命或关系结局。',
    other ? '这是' + relationship + '关系合盘。分别标出甲方与乙方的盘面依据，再讨论双方互动。保持自然语言，不虚构配对分数。' : '这是个人命盘。结合当前所选主题与盘面选择，延续用户的追问。',
  ];
  if (other && (relationship === '感情' || relationship === '合作')) {
    const section = HEMING_METHODOLOGY.split(/^### /m).find(part => part.startsWith(relationship === '合作' ? '八、事业合作' : '一、双宫联参'));
    if (section) guidelines.push('参考合盘知识库的方法节选：' + section.slice(0, 500));
  }
  guidelines.push('盘面选择 ' + JSON.stringify(selection));
  entries.forEach((entry, i) => guidelines.push((other ? (i === 0 ? '甲方' : '乙方') : '本盘') + '计算结果与参考资料 ' + JSON.stringify(entry)));
  return guidelines.join('\n\n');
}

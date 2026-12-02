'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ModelSettingsButton } from '@/components/ModelSettings';
import StarField from '@/components/StarField';
import { useTheme } from '@/components/ThemeProvider';
import styles from './home.module.css';

const tabs = [
  { id: 'tools', title: '排盘工具' },
  { id: 'learn', title: '学习资料' },
  { id: 'guide', title: '使用说明' },
] as const;
type Tab = typeof tabs[number]['id'];

const NI_TEACHINGS = [
  {
    title: '命宫为本，三方为用',
    body: '倪师始终强调，看命必先看命宫。命宫主星决定一个人的基本格局与天生性格，三方（财帛、官禄、迁移）则决定此人的「用武之地」。四宫联动才是完整的人生图景。',
  },
  {
    title: '对宫借星，不可忽视',
    body: '倪师的独到之处在于重视「对宫」。任何宫位若为空宫，必须借对宫星曜来论断，命宫的对面是迁移宫，两者互相影响，这是很多初学者容易忽略的关键。',
  },
  {
    title: '四化才是命运的手',
    body: '星曜只是基础，四化（化禄、化权、化科、化忌）才是决定运势好坏的关键。同一颗星，有化禄与有化忌，人生轨迹可以截然不同。倪师反复强调：不看四化，命盘只解了一半。',
  },
  {
    title: '大限十年，运势有节',
    body: '倪师将人生划分为12个大限，每个大限10年。他认为人在不同的大限宫位，际遇完全不同。了解自己现在走的是哪个大限、该宫位有何星曜，才能真正把握当下的运势。',
  },
];

const SIHUA_BRIEF: Record<string, { attr: string; brief: string }> = {
  '化禄': { attr: '吉化·增益', brief: '福星到宫，主财运与福气增益。所在宫位事物顺遂，能力增强，是命盘中最受欢迎的化星。' },
  '化权': { attr: '吉化·权威', brief: '权力星到宫，主掌控与领导力。所在宫位主强势与决断，喜入官禄宫与命宫，主事业上的实权。' },
  '化科': { attr: '吉化·名誉', brief: '科名星到宫，主声誉与贵人缘。所在宫位主文名与考运，有贵人扶持，宜学术、考试与公开场合。' },
  '化忌': { attr: '凶化·阻碍', brief: '劫数星到宫，主执念与阻碍。所在宫位需特别关注，该宫人生课题将成为重要考验。' },
};

const STAR_BRIEF: Record<string, { attr: string; brief: string }> = {
  '紫微': { attr: '土·帝王星', brief: '天皇贵星，统御众星。坐命者有孤傲之气，主权威显达，天生具备领导气质，适合独当一面的领导岗位。' },
  '天机': { attr: '木·智慧星', brief: '益寿星，主智谋与变动。聪慧机灵，善于筹谋，心思细腻，宜从事策划、顾问、技术类工作。' },
  '太阳': { attr: '火·官禄主', brief: '官禄主星，主声誉与名望。慷慨大度，重视公众形象，利官场与公职，男命力强，入庙时光明磊落。' },
  '武曲': { attr: '金·财帛主', brief: '财帛主星，主财务与决断。意志坚定，行动果敢，适合财务、金融、军警类职业，孤克之星，利晚婚。' },
  '天同': { attr: '水·福星', brief: '福德主星，主享乐与人缘。性情温和，人缘极好，注重生活品质，感情细腻，晚年运势佳。' },
  '廉贞': { attr: '火·才艺星', brief: '次桃花星，主才艺与情欲。才华出众，感情丰富，适合艺术、政界，多才多艺但需防桃花是非。' },
  '天府': { attr: '土·财库星', brief: '南斗主星，主财库与积蓄。稳重保守，理财能力强，是命盘的稳定力量，适合管理财务与行政。' },
  '太阴': { attr: '水·田宅主', brief: '田宅主星，主财富与阴柔。细腻温柔，感受力强，女命尤佳，利不动产与积蓄，适合文艺或服务业。' },
  '贪狼': { attr: '木水·桃花', brief: '桃花星，主欲望与才艺。多才多艺，欲望旺盛，社交活跃，宜从事艺术、公关、商业，人缘极好。' },
  '巨门': { attr: '水·是非星', brief: '暗星，主口才与是非。口才出众，思辨能力强，适合律师、教育、媒体，注意口舌是非，以辩才立身。' },
  '天相': { attr: '水·印星', brief: '印星，主辅佐与印绶。善于协调，重视礼节，正直守法，适合幕僚、行政、法律类工作，贵人运佳。' },
  '天梁': { attr: '土·荫星', brief: '荫星，主老成与荫蔽。正直稳重，慈悲心强，老天爷会保佑，适合医疗、社会工作、宗教领域。' },
  '七杀': { attr: '金火·将星', brief: '将星，主刚烈与开创。性格刚毅，行动力强，勇于挑战，适合创业、军警、竞争性行业，逢凶化吉。' },
  '破军': { attr: '水·耗星', brief: '耗星，主变动与开拓。勇于突破，不惧改变，一生变动大但有魄力，适合开拓型工作，走别人没走过的路。' },
};

function StarReference() {
  const [selected, setSelected] = useState('紫微');
  const entry = STAR_BRIEF[selected] ?? SIHUA_BRIEF[selected];
  return (
    <details className={styles.details}>
      <summary>十四主星与四化速查</summary>
      <div className={styles.reference}>
        <label htmlFor="reference-star">选择星曜或四化</label>
        <select id="reference-star" value={selected} onChange={event => setSelected(event.target.value)}>
          <optgroup label="十四主星">{Object.keys(STAR_BRIEF).map(name => <option key={name}>{name}</option>)}</optgroup>
          <optgroup label="四化">{Object.keys(SIHUA_BRIEF).map(name => <option key={name}>{name}</option>)}</optgroup>
        </select>
      </div>
      <p aria-live="polite"><strong>{selected} · {entry.attr}</strong><br />{entry.brief}</p>
    </details>
  );
}

const tools = [
  { href: '/chart', title: '单人排盘', description: '按出生时间排出十二宫命盘，查看星曜、大限流年和本命报告。' },
  { href: '/heming', title: '双人合盘', description: '输入两个人的出生资料，对照两张命盘，向 AI 追问相处与沟通。' },
  { href: '/history', title: '本机历史', description: '打开已保存的单盘和合盘，接着上次的解读继续提问。' },
];

const resources = [
  { href: '/knowledge', title: '紫微斗数知识库', description: '按十四主星查星义，了解主星在命盘中的含义。' },
  { href: '/library', title: '古籍原典库', description: '阅读《紫微斗数全集》《紫微斗数全书》和《骨髓赋》，也可以按关键词检索原文。' },
];

function EntryCards({ entries }: { entries: typeof resources }) {
  return (
    <div className={styles.cards}>
      {entries.map(({ href, title, description }) => (
        <Link key={href} href={href} className={styles.card} aria-labelledby={'entry-' + href.slice(1)}>
          <h2 id={'entry-' + href.slice(1)}>{title}<span aria-hidden="true">↗</span></h2>
          <p>{description}</p>
        </Link>
      ))}
    </div>
  );
}

function Guide() {
  return (
    <div className={styles.guide}>
      <section>
        <h2>这里可以排什么盘？</h2>
        <p>目前支持紫微斗数的单人排盘与双人合盘。引擎也会计算出生年月日时的四柱，但还没有独立的八字解读、周易起卦或奇门遁甲排盘功能。</p>
      </section>
      <section>
        <h2>本命报告和 AI 解读怎么用？</h2>
        <p>起盘后可以按主题查看本机资料中的本命报告。想针对这张盘追问时，先在首页配置模型，再打开排盘页的「AI 解读」。</p>
      </section>
      <details className={styles.details}>
        <summary>倪海厦与紫微斗数</summary>
        <p>本项目的紫微学习资料参考倪海厦《天纪》与传统三合派古籍。阅读命盘时，可以从下面四个角度入手。</p>
        <dl>{NI_TEACHINGS.map(teaching => (
          <div key={teaching.title}><dt>{teaching.title}</dt><dd>{teaching.body}</dd></div>
        ))}</dl>
      </details>
    </div>
  );
}

export default function HomePage() {
  const router = useRouter();
  const { toggle } = useTheme();
  const [settingsNotice, setSettingsNotice] = useState('');
  const [selected, setSelected] = useState<Tab>('tools');
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    function readLocation() {
      const current = tabs.find(tab => '#' + tab.id === window.location.hash);
      setSelected(current?.id ?? 'tools');
    }
    readLocation();
    window.addEventListener('hashchange', readLocation);
    window.addEventListener('popstate', readLocation);
    return () => {
      window.removeEventListener('hashchange', readLocation);
      window.removeEventListener('popstate', readLocation);
    };
  }, []);

  function selectTab(tab: Tab) {
    setSelected(tab);
    if (window.location.hash !== '#' + tab) window.history.replaceState(null, '', '#' + tab);
  }

  function handleKeys(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    switch (event.key) {
      case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
      case 'ArrowRight': next = (index + 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabs[next].id);
    buttons.current[next]?.focus();
  }

  return (
    <div className={styles.home}>
      <StarField />
      <header className={styles.header}>
        <nav aria-label="主导航" className={styles.nav}>
          <Link href="/" className={styles.wordmark}>紫微命盘</Link>
          <div className={styles.navLinks}>
            <button type="button" onClick={toggle} aria-label="切换亮色或暗色主题">
              <span className={styles.whenDark}>亮色</span><span className={styles.whenLight}>暗色</span>
            </button>
            <Link href="/history">本机历史</Link>
            <button type="button" onClick={() => router.push('/heming')}>合盘</button>
            <button type="button" className={styles.navChart} onClick={() => router.push('/chart')}>立即起盘</button>
          </div>
        </nav>
      </header>
      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="home-title">
          <h1 id="home-title">紫微命盘</h1>
          <p>输入出生年月日时，查看十二宫命盘与本命报告。<br className={styles.mobileBreak} />也可以用 AI 解读盘面、继续追问。</p>
          <div className={styles.actions}>
            <Link href="/chart" className={styles.primary}>立即起盘</Link>
            <ModelSettingsButton className={styles.settings}
              onSaved={() => setSettingsNotice('模型设置已保存，新开的单人排盘和双人合盘将使用所选服务。')}
              onReset={() => setSettingsNotice('已恢复此服务的环境配置。')} />
          </div>
          <p role="status" className={styles.notice}>{settingsNotice}</p>
        </section>
        <div className={styles.directory}>
          <div role="tablist" aria-label="首页栏目" className={styles.tabs}>
            {tabs.map((tab, i) => (
              <button key={tab.id} id={'tab-' + tab.id} type="button" role="tab"
                ref={element => { buttons.current[i] = element; }}
                aria-controls={'panel-' + tab.id} aria-selected={selected === tab.id}
                tabIndex={selected === tab.id ? 0 : -1}
                onKeyDown={event => handleKeys(event, i)} onClick={() => selectTab(tab.id)}>
                {tab.title}
              </button>
            ))}
          </div>
          {tabs.map(tab => (
            <div key={tab.id} role="tabpanel" id={'panel-' + tab.id} aria-labelledby={'tab-' + tab.id}
              tabIndex={0} hidden={selected !== tab.id} className={styles.panel}>
              {tab.id === 'tools' && <EntryCards entries={tools} />}
              {tab.id === 'learn' && <><EntryCards entries={resources} /><StarReference /></>}
              {tab.id === 'guide' && <Guide />}
            </div>
          ))}
        </div>
      </main>
      <footer className={styles.footer}>
        <p>紫微斗数 · 传统文化学习参考</p>
        <div><Link href="/terms">服务条款</Link><Link href="/privacy">隐私政策</Link></div>
      </footer>
    </div>
  );
}

import type { BirthFormState } from '../../components/BirthForm';
import type { ChatMessage, Provider } from '../reading-client';
import { formToBirthInfo } from './share';
import { generateChart } from './algorithm';

export const RELATIONSHIPS = ['感情', '合作', '亲子', '朋友'] as const;
export type Relationship = typeof RELATIONSHIPS[number];
export type PairSnapshot = {
  formA: BirthFormState; formB: BirthFormState; relationship: Relationship;
  messages: ChatMessage[]; provider: Provider;
};

export function pairRequest(forms: [BirthFormState | null, BirthFormState | null], relationship: Relationship,
  history: ChatMessage[], question: string, provider: Provider) {
  const [chartA, chartB] = forms.map((form, index) => {
    const label = index === 0 ? '甲方' : '乙方';
    if (!form?.year || !form.month || !form.day || !form.gender ||
        (!form.unknownTime && (form.clockHour === '' || form.clockMinute === ''))) {
      throw new Error('请填写' + label + '完整出生信息。');
    }
    try { return generateChart(formToBirthInfo(form)); }
    catch { throw new Error(label + '出生日期或时辰无效，请检查。'); }
  });
  const messages: ChatMessage[] = [...history, { role: 'user', content: question }];
  return { chartA, chartB, relationship, provider, question, messages };
}

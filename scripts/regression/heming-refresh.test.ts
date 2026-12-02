import assert from 'node:assert/strict';
import type { BirthFormState } from '../../components/BirthForm';
import { pairRequest } from '../../lib/ziwei/pair-reading';

const formA: BirthFormState = { name: '甲', year: '1990', month: '1', day: '1', clockHour: '8', clockMinute: '0',
  unknownTime: false, gender: 'male', province: '', city: '', longitude: 120 };
const formB = { ...formA, name: '乙', year: '1995', gender: 'female' as const };
const first = pairRequest([formA, formB], '合作', [], '关系特点？', 'ollama');
const history = [...first.messages, {role: 'assistant' as const, content: '示例回答'}];
const second = pairRequest([{...formA, year: '1991'}, formB], '合作', history, '如何沟通？', 'ollama');
assert.equal(first.chartA.birthInfo.year, 1990);
assert.equal(second.chartA.birthInfo.year, 1991);
assert.deepEqual(second.chartB.birthInfo, first.chartB.birthInfo);
assert.equal(second.relationship, '合作');
assert.deepEqual(second.messages, [...history, {role: 'user', content: '如何沟通？'}]);
assert.throws(() => pairRequest([null, formB], '朋友', [], '测试', 'ollama'), /甲方/);
assert.throws(() => pairRequest([formA, {...formB, month:'2', day:'30'}], '朋友', [], '测试', 'ollama'), /乙方/);
console.log('合盘根据当前资料重算双方命盘，并保留追问上下文。');

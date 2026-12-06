import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RULES,
  donationCredit,
  donationSummary,
  clampDonation,
  pensionEligible,
  pensionRate,
  pensionSummary,
  cardThreshold,
  cardGuide,
  applyTaxCap,
  computeAll,
  toWon,
  overTier2PerManwon,
  donationComparison,
  cardTaxExample,
} from './calc.js';

// SPEC §10.2 T1~T7: 고향사랑기부
const donationVectors = [
  // [기부액, 소득세, 지방세, 합계, 답례품, 순혜택]
  ['T1', 0, 0, 0, 0, 0, 0],
  ['T2', 100_000, 90_909, 9_090, 99_999, 30_000, 29_999],
  ['T3', 150_000, 110_909, 11_090, 121_999, 45_000, 16_999],
  ['T4', 200_000, 130_909, 13_090, 143_999, 60_000, 3_999],
  ['T5', 1_000_000, 250_909, 25_090, 275_999, 300_000, -424_001],
  ['T6', 20_000_000, 3_100_909, 310_090, 3_410_999, 6_000_000, -10_589_001],
];

for (const [id, g, inc, loc, total, gift, net] of donationVectors) {
  test(`${id} 기부 ${g.toLocaleString()}원`, () => {
    const r = donationSummary(g);
    assert.equal(r.credit.incomeTax, inc);
    assert.equal(r.credit.localTax, loc);
    assert.equal(r.credit.total, total);
    assert.equal(r.gift, gift);
    assert.equal(r.netBenefit, net);
    assert.equal(r.totalBenefit, total + gift);
  });
}

test('SPEC §5.1 검증표 추가 기준값 (5만·30만·50만)', () => {
  assert.equal(donationSummary(50_000).credit.total, 49_999);
  assert.equal(donationSummary(50_000).netBenefit, 14_999);
  assert.equal(donationSummary(300_000).credit.total, 160_499);
  assert.equal(donationSummary(300_000).netBenefit, -49_501);
  assert.equal(donationSummary(500_000).credit.total, 193_499);
  assert.equal(donationSummary(500_000).netBenefit, -156_501);
});

test('T7 기부 25,000,000 → 20,000,000 클램프 + 경고', () => {
  const r = donationSummary(25_000_000);
  assert.equal(r.donation, 20_000_000);
  assert.equal(r.clamped, true);
  assert.equal(r.credit.total, 3_410_999);
  assert.deepEqual(clampDonation(25_000_000), { value: 20_000_000, clamped: true });
  assert.deepEqual(clampDonation(20_000_000), { value: 20_000_000, clamped: false });
});

test('기부 구간 경계값 (100,001 / 200,001 / 음수)', () => {
  assert.equal(donationCredit(100_001).incomeTax, 90_909);
  assert.equal(donationCredit(200_001).incomeTax, 130_909);
  assert.equal(donationCredit(-5).total, 0);
});

// T8~T13: 연금저축·IRP
test('T8 총급여 5,000만 / 연금 300만 / IRP 0', () => {
  const r = pensionSummary(50_000_000, 3_000_000, 0);
  assert.equal(r.total, 3_000_000);
  assert.equal(r.rate, 16.5);
  assert.equal(r.roomTotal, 6_000_000);
  assert.equal(r.roomPension, 3_000_000);
  assert.equal(r.credit, 495_000);
  assert.equal(r.additionalSaving, 990_000);
  assert.equal(r.maxCredit, 1_485_000);
});

test('T9 총급여 6,000만 / 연금 600만 / IRP 0', () => {
  const r = pensionSummary(60_000_000, 6_000_000, 0);
  assert.equal(r.total, 6_000_000);
  assert.equal(r.rate, 13.2);
  assert.equal(r.roomTotal, 3_000_000);
  assert.equal(r.roomPension, 0);
  assert.equal(r.additionalSaving, 396_000);
  assert.equal(r.maxCredit, 1_188_000);
});

test('T10 / T11 총급여 5,500만 경계', () => {
  assert.equal(pensionRate(55_000_000), 16.5);
  assert.equal(pensionRate(55_000_001), 13.2);
});

test('T12 연금 900만 / IRP 0 → 공제대상 600만, IRP 잔여 300만', () => {
  const e = pensionEligible(9_000_000, 0);
  assert.equal(e.total, 6_000_000);
  assert.equal(e.pensionExcess, 3_000_000);
  assert.equal(pensionSummary(60_000_000, 9_000_000, 0).roomTotal, 3_000_000);
});

test('T13 연금 200만 / IRP 800만 → 공제대상 900만 (IRP 100만 제외)', () => {
  const e = pensionEligible(2_000_000, 8_000_000);
  assert.equal(e.total, 9_000_000);
  assert.equal(e.eligibleIrp, 7_000_000);
  assert.equal(e.irpExcess, 1_000_000);
});

test('연금 900만 채울 때 최대 절세 1,485,000 / 1,188,000', () => {
  assert.equal(pensionSummary(50_000_000, 6_000_000, 3_000_000).credit, 1_485_000);
  assert.equal(pensionSummary(60_000_000, 6_000_000, 3_000_000).credit, 1_188_000);
});

// T14: 결정세액 캡
test('T14 결정세액 50만 + 고향 10만 + 연금 99만 → 합계 50만, 초과 589,999', () => {
  const r = applyTaxCap(500_000, 99_999, 990_000);
  assert.equal(r.total, 500_000);
  assert.equal(r.excess, 589_999);
  assert.equal(r.capped, true);
  // 연금분부터 줄인다
  assert.equal(r.donationApplied, 99_999);
  assert.equal(r.pensionApplied, 400_001);
});

test('결정세액 미입력이면 한도 없음, 0이면 0', () => {
  assert.deepEqual(applyTaxCap(null, 99_999, 990_000).total, 1_089_999);
  assert.equal(applyTaxCap(null, 99_999, 990_000).capped, false);
  assert.equal(applyTaxCap(0, 99_999, 990_000).total, 0);
});

// T15~T16: 카드
test('T15 카드 문턱 25%', () => {
  assert.equal(cardThreshold(50_000_000), 12_500_000);
});

test('T16 총급여 5,000만 / 카드 2,000만 → 남은 문턱 0, 초과 750만', () => {
  const r = cardGuide(50_000_000, 20_000_000);
  assert.equal(r.remaining, 0);
  assert.equal(r.excess, 7_500_000);
  assert.equal(r.baseLimit, RULES.cardBaseLimitLow);
  assert.equal(cardGuide(80_000_000, null).baseLimit, RULES.cardBaseLimitHigh);
  assert.equal(cardGuide(50_000_000, null).remaining, null);
});

// SPEC §3.2 대표 시나리오
test('김 대리 시나리오: 고향 10만 + IRP 600만 → 약 109만 원', () => {
  const r = computeAll({ grossSalary: 50_000_000, finalTax: 2_000_000, donation: 0, pension: 3_000_000, irp: 0 });
  assert.equal(r.recommend.donation, 100_000);
  assert.equal(r.recommend.pensionAdd, 6_000_000);
  assert.equal(r.recommend.saving, 1_089_999);
  assert.equal(r.recommend.capped, false);
});

test('결정세액이 부족하면 연금 추가 권장액을 줄인다', () => {
  const r = computeAll({ grossSalary: 50_000_000, finalTax: 500_000, donation: 0, pension: 0, irp: 0 });
  assert.equal(r.recommend.donation, 100_000);
  // 남은 세액 400,001 / 16.5% → 만 원 단위 내림 242만 원
  assert.equal(r.recommend.pensionAdd, 2_420_000);
  assert.ok(r.recommend.saving <= 500_000);
});

test('총급여 미입력이면 결과 없음', () => {
  assert.equal(computeAll({ grossSalary: 0 }).ready, false);
});

test('toWon: 만 원 → 원 (소수점 반올림)', () => {
  assert.equal(toWon(5000), 50_000_000);
  assert.equal(toWon(5000.5), 50_005_000);
  assert.equal(toWon(0.00001), 0);
});

test('20만 원 초과분 1만 원당 회수액: 세금 1,650 + 답례품 3,000 = 4,650', () => {
  assert.deepEqual(overTier2PerManwon(), { tax: 1_650, gift: 3_000, total: 4_650 });
});

test('비교표: 10만 원이 가성비 1위, 내 기부액 행은 다를 때만', () => {
  const rows = donationComparison(0);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].best, true);
  assert.equal(donationComparison(200_000).length, 2);
  assert.equal(donationComparison(300_000).length, 3);
});

test('카드 예시: 체크카드 1만 원당 3,000원, 소득공제 100만 원 ≈ 세금 165,000원', () => {
  assert.equal(cardGuide(50_000_000, null).perManwon.debit, 3_000);
  assert.equal(cardTaxExample(1_000_000), 165_000);
});

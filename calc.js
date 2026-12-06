// 2026 연말정산 · 고향사랑기부 환급 계산기 — 순수 계산 모듈
// 금액은 모두 원 단위 정수. 절사는 내림. DOM 의존 없음 (브라우저·Node 공용 ESM).
// 근거: SPEC.md §5

export const RULES = {
  // 고향사랑기부 (조특법 §58, 2026.1.1. 이후 기부분)
  donationAnnualCap: 20_000_000,
  donationTier1: 100_000,
  donationTier2: 200_000,
  donationRate1Num: 100, // 10만 원 이하: × 100/110
  donationRate1Den: 110,
  donationRate2: 40, // % (지방세 포함 44%)
  donationRate3: 15, // % (지방세 포함 16.5%)
  localTaxDivisor: 10, // 지방소득세 = 소득세 공제액의 10%
  giftRatio: 30, // % 답례품 최대

  // 연금저축·IRP (소득세법 §59의3)
  pensionSelfCap: 6_000_000,
  pensionTotalCap: 9_000_000,
  pensionRateLow: 16.5, // % (지방세 포함)
  pensionRateHigh: 13.2, // %
  pensionRateThreshold: 55_000_000,

  // 카드 소득공제 (조특법 §126의2)
  cardThresholdRatio: 25, // %
  cardBaseLimitLow: 3_000_000,
  cardBaseLimitHigh: 2_500_000,
  cardExtraLimitLow: 3_000_000,
  cardExtraLimitHigh: 2_000_000,
  cardLimitThreshold: 70_000_000,
  cardRates: { credit: 15, debit: 30, market: 40, transit: 40, culture: 30 }, // %
  cardExampleTaxRate: 16.5, // % 과표 1,500만~3,000만 구간 한계세율(지방세 포함) 예시

  // 입력 범위 (만 원)
  inputs: {
    grossSalary: { min: 0, max: 20_000, step: 100, def: 5_000 },
    finalTax: { min: 0, max: 5_000, step: 10, def: null },
    donation: { min: 0, max: 2_000, step: 10, def: 0 },
    pension: { min: 0, max: 1_800, step: 10, def: 0 },
    irp: { min: 0, max: 1_800, step: 10, def: 0 },
    cardSpend: { min: 0, max: 20_000, step: 10, def: null },
  },
  manwon: 10_000,
  recommendRoundUnit: 10_000, // 연금 추가 권장액은 만 원 단위 내림
};

/** 만 원(소수 가능) → 원 정수. 소수점은 원 단위 반올림(SPEC §5.6). */
export function toWon(manwon) {
  return Math.round(manwon * RULES.manwon);
}

/** 정수 % 곱셈 후 내림. 13.2 같은 소수 %는 천분율로 바꿔 정수 연산한다. */
function pct(amount, percent) {
  const permille = Math.round(percent * 10);
  return Math.floor((amount * permille) / 1000);
}

// ─── 고향사랑기부 ─────────────────────────────────────────

export function clampDonation(g) {
  const v = Math.max(0, g);
  if (v > RULES.donationAnnualCap) return { value: RULES.donationAnnualCap, clamped: true };
  return { value: v, clamped: false };
}

export function donationCredit(g) {
  if (!(g > 0)) return { incomeTax: 0, localTax: 0, total: 0 };
  const { donationTier1: t1, donationTier2: t2 } = RULES;
  const base = Math.floor((t1 * RULES.donationRate1Num) / RULES.donationRate1Den); // 90,909
  let incomeTax;
  if (g <= t1) {
    incomeTax = Math.floor((g * RULES.donationRate1Num) / RULES.donationRate1Den);
  } else if (g <= t2) {
    incomeTax = base + Math.floor(((g - t1) * RULES.donationRate2) / 100);
  } else {
    incomeTax =
      base +
      Math.floor(((t2 - t1) * RULES.donationRate2) / 100) +
      Math.floor(((g - t2) * RULES.donationRate3) / 100);
  }
  const localTax = Math.floor(incomeTax / RULES.localTaxDivisor);
  return { incomeTax, localTax, total: incomeTax + localTax };
}

export function donationGift(g) {
  return Math.floor((Math.min(Math.max(g, 0), RULES.donationAnnualCap) * RULES.giftRatio) / 100);
}

export function donationSummary(rawG) {
  const { value: g, clamped } = clampDonation(rawG);
  const credit = donationCredit(g);
  const gift = donationGift(g);
  return {
    donation: g,
    clamped,
    credit,
    gift,
    totalBenefit: credit.total + gift,
    netBenefit: credit.total + gift - g,
    effectiveRate: g > 0 ? credit.total / g : 0,
  };
}

/** 비교표 행: 10만 / 20만 / (다르면) 내 기부액. 순혜택 최대 행에 best 표시. */
export function donationComparison(myDonation) {
  const amounts = [RULES.donationTier1, RULES.donationTier2];
  const rows = amounts.map((a) => ({ ...donationSummary(a), mine: false }));
  if (myDonation > 0 && !amounts.includes(clampDonation(myDonation).value)) {
    rows.push({ ...donationSummary(myDonation), mine: true });
  }
  // 가성비 1위: 원금 대비 총 혜택 비율이 가장 높은 행
  let best = 0;
  rows.forEach((r, i) => {
    if (r.totalBenefit / r.donation > rows[best].totalBenefit / rows[best].donation) best = i;
  });
  rows.forEach((r, i) => (r.best = i === best));
  return rows;
}

/** 20만 원 초과분 1만 원당 세금·답례품 회수액 (비교표 하단 고정 문장용) */
export function overTier2PerManwon() {
  const unit = RULES.manwon;
  const income = Math.floor((unit * RULES.donationRate3) / 100);
  const tax = income + Math.floor(income / RULES.localTaxDivisor);
  const gift = Math.floor((unit * RULES.giftRatio) / 100);
  return { tax, gift, total: tax + gift };
}

// ─── 연금저축·IRP ─────────────────────────────────────────

export function pensionEligible(pension, irp) {
  const p0 = Math.max(pension, 0);
  const i0 = Math.max(irp, 0);
  const p = Math.min(p0, RULES.pensionSelfCap);
  const irpCap = Math.max(0, RULES.pensionTotalCap - p);
  const i = Math.min(i0, irpCap);
  return {
    eligiblePension: p,
    eligibleIrp: i,
    total: p + i,
    pensionExcess: p0 - p,
    irpExcess: i0 - i,
  };
}

export function pensionRate(grossSalary) {
  return grossSalary <= RULES.pensionRateThreshold ? RULES.pensionRateLow : RULES.pensionRateHigh;
}

export function pensionCredit(eligibleAmount, grossSalary) {
  return pct(eligibleAmount, pensionRate(grossSalary));
}

export function pensionSummary(grossSalary, pension, irp) {
  const e = pensionEligible(pension, irp);
  const rate = pensionRate(grossSalary);
  const roomTotal = RULES.pensionTotalCap - e.total; // IRP로 채울 수 있는 전체 잔여
  const roomPension = Math.min(RULES.pensionSelfCap - e.eligiblePension, roomTotal);
  const credit = pct(e.total, rate);
  const maxCredit = pct(RULES.pensionTotalCap, rate);
  return {
    ...e,
    rate,
    credit,
    roomTotal,
    roomPension,
    additionalSaving: maxCredit - credit,
    maxCredit,
  };
}

// ─── 카드 소득공제 가이드 ─────────────────────────────────

export function cardThreshold(grossSalary) {
  return Math.floor((Math.max(grossSalary, 0) * RULES.cardThresholdRatio) / 100);
}

export function cardGuide(grossSalary, cardSpend) {
  const threshold = cardThreshold(grossSalary);
  const high = grossSalary > RULES.cardLimitThreshold;
  const has = cardSpend !== null && cardSpend !== undefined;
  return {
    threshold,
    remaining: has ? Math.max(0, threshold - cardSpend) : null,
    excess: has ? Math.max(0, cardSpend - threshold) : null,
    baseLimit: high ? RULES.cardBaseLimitHigh : RULES.cardBaseLimitLow,
    extraLimit: high ? RULES.cardExtraLimitHigh : RULES.cardExtraLimitLow,
    cultureEligible: !high,
    rates: RULES.cardRates,
    // 1만 원당 소득공제 증가분
    perManwon: {
      credit: Math.floor((RULES.manwon * RULES.cardRates.credit) / 100),
      debit: Math.floor((RULES.manwon * RULES.cardRates.debit) / 100),
      market: Math.floor((RULES.manwon * RULES.cardRates.market) / 100),
    },
  };
}

/** 소득공제액 → 대략적 절세액(예시 한계세율) */
export function cardTaxExample(deduction) {
  return pct(deduction, RULES.cardExampleTaxRate);
}

// ─── 결정세액 캡 ──────────────────────────────────────────

/**
 * 세액공제 합계를 결정세액으로 캡한다. 연금분부터 줄인다.
 * finalTax가 null이면(미입력) 한도 없음.
 */
export function applyTaxCap(finalTax, donationCr, pensionCr) {
  const uncapped = donationCr + pensionCr;
  if (finalTax === null || finalTax === undefined) {
    return { total: uncapped, uncapped, excess: 0, capped: false, donationApplied: donationCr, pensionApplied: pensionCr };
  }
  const limit = Math.max(0, finalTax);
  const total = Math.min(limit, uncapped);
  const donationApplied = Math.min(donationCr, total);
  const pensionApplied = total - donationApplied;
  return { total, uncapped, excess: uncapped - total, capped: uncapped > limit, donationApplied, pensionApplied };
}

// ─── 전체 계산 ────────────────────────────────────────────

/**
 * inputs: 원 단위. 미입력은 null.
 * { grossSalary, finalTax, donation, pension, irp, cardSpend }
 */
export function computeAll(inputs) {
  const gross = inputs.grossSalary ?? 0;
  if (!(gross > 0)) return { ready: false };
  const finalTax = inputs.finalTax ?? null;
  const donationIn = inputs.donation ?? 0;
  const pensionIn = inputs.pension ?? 0;
  const irpIn = inputs.irp ?? 0;
  const cardSpend = inputs.cardSpend ?? null;

  const donation = donationSummary(donationIn);
  const pension = pensionSummary(gross, pensionIn, irpIn);
  const current = applyTaxCap(finalTax, donation.credit.total, pension.credit);

  // 권장 기부액 (SPEC §4.3)
  let recDonation;
  if (donation.donation < RULES.donationTier1) recDonation = RULES.donationTier1;
  else if (donation.donation < RULES.donationTier2) recDonation = RULES.donationTier2;
  else recDonation = donation.donation;
  const recDonationSummary = donationSummary(recDonation);

  // 권장 연금 추가액: 남은 한도. 결정세액을 넘으면 그만큼 줄인다.
  let pensionAdd = pension.roomTotal;
  if (finalTax !== null) {
    const room = Math.max(0, finalTax - recDonationSummary.credit.total - pension.credit);
    const permille = Math.round(pension.rate * 10);
    // floor(X * permille / 1000) <= room 을 만족하는 최대 X
    const maxX = Math.floor(((room + 1) * 1000 - 1) / permille);
    if (maxX < pensionAdd) {
      pensionAdd = Math.floor(maxX / RULES.recommendRoundUnit) * RULES.recommendRoundUnit;
    }
  }
  const afterPensionCredit = pensionCredit(pension.total + pensionAdd, gross);
  const after = applyTaxCap(finalTax, recDonationSummary.credit.total, afterPensionCredit);

  const donationGain = recDonationSummary.credit.total - donation.credit.total;
  const pensionGain = afterPensionCredit - pension.credit;

  return {
    ready: true,
    finalTax,
    donation,
    pension,
    card: cardGuide(gross, cardSpend),
    comparison: donationComparison(donation.donation),
    current,
    recommend: {
      donation: recDonation,
      donationAdd: recDonation - donation.donation,
      donationGain,
      donationIsOptional: donation.donation >= RULES.donationTier1, // 10만→20만은 "여유가 있으면"
      pensionAdd,
      pensionGain,
      saving: after.total - current.total,
      after,
      capped: after.capped,
      excess: after.excess,
    },
  };
}

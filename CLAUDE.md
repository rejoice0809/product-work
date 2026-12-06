# CLAUDE.md — 작업 지침서

이 저장소는 **2026 연말정산 · 고향사랑기부 환급 계산기**를 만드는 공개 저장소입니다.
클로드 코드(Claude Code)는 이 문서를 먼저 읽고, 구현 전에 `SPEC.md`를 반드시 통과하세요.
`SPEC.md`가 제품의 기준이며, 이 문서는 "어떻게 작업할지"를 정합니다.
충돌하면 `SPEC.md`가 우선합니다.

---

## 0. 한 줄 요약

로그인·서버 없이, 모바일 375px 한 화면에서 **총급여만 넣으면 3초 안에** 고향사랑기부(10만 vs 20만), 연금저축·IRP, 12월 카드 절세 효과를 계산하는 **정적 단일 페이지 웹앱**.

---

## 1. 시작 전 체크리스트

1. `SPEC.md` §5(계산 로직), §8(고지 문구), §10(수용 기준)을 끝까지 읽는다.
2. 작업 전 `git status`가 깨끗한지 확인한다. `main`에서 직접 작업해도 된다(1인 저장소).
3. 새 기능은 **테스트 벡터를 먼저** `calc.test.js`에 추가하고, 실패를 확인한 뒤 구현한다.
4. 화면 문구를 바꾸면 FAQ JSON-LD(`index.html`)의 같은 문구도 함께 바꾼다.

---

## 2. 기술 스택 (권장안 고정)

- **순수 HTML + CSS + Vanilla JS (ES2022, ESM)**. 프레임워크·번들러·CDN 라이브러리 금지.
- 이유: 정적 호스팅(GitHub Pages)에서 빌드 없이 서빙, 초기 로딩 최소화, 유지보수 단순.
- 허용: `node:test`(테스트), `npx serve`/`python3 -m http.server`(로컬 확인), `npx lighthouse`(점검).
- 외부 런타임 의존성 **0개**. API 호출 **0회**(애드센스 제외).
- Vite/Next.js는 정적 빌드가 꼭 필요해질 때만, `SPEC.md` 합의 후 도입한다. 지금은 도입하지 않는다.

### 디렉터리

```
index.html      시맨틱 마크업 + 메타/OG/JSON-LD
styles.css      모바일 우선 CSS, CSS 변수 사용
app.js          DOM 바인딩·이벤트·렌더링만
calc.js         순수 계산 함수 + RULES 상수 (DOM 접근 금지)
calc.test.js    node:test 단위 테스트
assets/og.png   1200×630 OG 이미지
robots.txt / sitemap.xml / ads.txt
```

---

## 3. 명령

```bash
# 로컬 실행 (빌드 없음)
python3 -m http.server 8080
# 또는
npx serve .

# 단위 테스트 (필수)
node --test

# 성능·SEO 점검 (선택)
npx lighthouse http://localhost:8080 --view --preset=desktop
npx lighthouse http://localhost:8080 --view --form-factor=mobile
```

- `package.json`은 `"type": "module"`과 `"scripts": { "test": "node --test" }`만 둔다. 의존성 추가 금지.
- 테스트가 실패하면 커밋하지 않는다.

---

## 4. 코드 원칙

### 4.1 계산

- 금액은 **원 단위 정수**. 입력(만 원)에서 `× 10_000` 변환은 입력 경계에서 한 번만.
- 백분율은 정수 분자/분모로 계산한다.
  ```js
  Math.floor(g * 100 / 110);   // 10만 원 이하 구간
  Math.floor(x * 40 / 100);    // 40% 구간
  Math.floor(x * 15 / 100);    // 15% 구간
  Math.floor(incomeTax / 10);  // 지방소득세
  ```
  `x * 0.44` 같은 부동소수 곱셈은 1원 오차를 만든다. 쓰지 않는다.
- 절사는 항상 내림. 반올림·올림 금지.
- 상수는 `calc.js`의 `RULES` 객체에만 둔다. UI/렌더링 코드에 숫자 하드코딩 금지.
  ```js
  export const RULES = {
    donationAnnualCap: 20_000_000,
    donationTier1: 100_000,
    donationTier2: 200_000,
    donationRate2: 40,     // %
    donationRate3: 15,     // %
    giftRatio: 30,         // %
    pensionSelfCap: 6_000_000,
    pensionTotalCap: 9_000_000,
    pensionRateLow: 16.5,  // % (지방세 포함)
    pensionRateHigh: 13.2, // %
    pensionRateThreshold: 55_000_000,
    cardThresholdRatio: 25, // %
    cardBaseLimitLow: 3_000_000,
    cardBaseLimitHigh: 2_500_000,
  };
  ```
- 세액공제 합계는 `min(결정세액, 고향 + 연금)`으로 캡한다. 초과분은 표시만 하고 더하지 않는다.
- `calc.js`는 `document`, `window`를 참조하지 않는다. Node에서 그대로 import해 테스트한다.
- 반환값은 숫자와 구조화 객체만. 문자열 포맷(콤마, 만 원)은 `app.js`에서 한다.

### 4.2 표시

- 천 단위 콤마: `new Intl.NumberFormat('ko-KR')`.
- 만 원 표기: `143999` → `"14.4만 원"`, `1090000` → `"109만 원"`, 1억 이상 → `"1억 2,340만 원"`.
- 정확한 원액은 `<details>` 또는 툴팁에 병기한다.
- 0원은 `"0원"`, 미입력은 `"—"`로 구분한다.

### 4.3 DOM·이벤트

- `app.js`는 `input` 이벤트에 즉시 반응한다. 디바운스는 최대 150ms.
- 슬라이더와 숫자 입력은 같은 상태 객체를 공유한다(단일 소스).
- 렌더링은 `textContent` 사용. 사용자 입력을 `innerHTML`에 넣지 않는다(XSS 방지).
- 결과 영역은 `aria-live="polite"`, 오류는 `role="alert"`.
- localStorage 키는 `ye2026:inputs` 하나. 저장 실패(사생활 보호 모드)는 조용히 무시한다.

### 4.4 스타일

- 모바일 우선. `375px`에서 가로 스크롤 0. 브레이크포인트 `480px`, `1024px`.
- CSS 변수로 색·간격·타이포를 정의한다. 인라인 스타일 금지.
- 터치 타깃 ≥ 44×44px, 본문 ≥ 16px, 대비 ≥ 4.5:1.
- 시스템 폰트만 사용. 웹폰트·아이콘 폰트 금지.

---

## 5. 도메인 규칙 (절대 임의 변경 금지)

| 항목 | 2026년 귀속 기준 |
| --- | --- |
| 고향사랑기부 세액공제 | 10만 원 이하 100/110(지방세 포함 100%), 10만~20만 원 40%(44%), 20만 원 초과 15%(16.5%) |
| 고향사랑기부 한도 | 개인 연 2,000만 원 |
| 답례품 | 기부액의 30% 이내(조례별 상이, 계산은 최대 30% 가정) |
| 주소지 기부 | 주민등록상 광역·기초 자치단체 모두 불가 |
| 연금저축 한도 | 연 600만 원 |
| 연금저축+IRP 합산 한도 | 연 900만 원 |
| 연금 공제율 | 총급여 5,500만 원 이하 16.5%, 초과 13.2%(지방세 포함) |
| 카드 문턱 | 총급여의 25% 초과분 |
| 카드 공제율 | 신용 15%, 체크·현금영수증 30%, 전통시장·대중교통 40% |
| 카드 기본한도 | 총급여 7,000만 원 이하 300만 원, 초과 250만 원(자녀 1명당 50/25만 원, 최대 100/50만 원) |
| 카드 추가한도 | 전통시장·대중교통 합산 300만 원(7,000만 원 초과 200만 원) |
| 납입·기부 마감 | 2026년 12월 31일 |

- 위 수치를 바꿔야 하는 근거(법 개정)가 있으면 **코드보다 `SPEC.md`를 먼저** 고치고, 변경 이력에 날짜·근거를 남긴 뒤 테스트 벡터를 갱신한다.
- 특별재난지역 33%, ISA 전환 300만 원, 지자체 이벤트 금액은 MVP 계산에 넣지 않는다.

---

## 6. 테스트

`calc.test.js`는 아래를 반드시 포함한다(전체 표는 `SPEC.md` §10.2).

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { donationSummary, pensionEligible, cardThreshold } from './calc.js';

test('10만 원 기부: 공제 99,999 / 답례품 30,000 / 순 +29,999', () => {
  const r = donationSummary(100_000);
  assert.equal(r.credit.total, 99_999);
  assert.equal(r.credit.incomeTax, 90_909);
  assert.equal(r.credit.localTax, 9_090);
  assert.equal(r.gift, 30_000);
  assert.equal(r.netBenefit, 29_999);
});

test('20만 원 기부: 143,999 / 60,000 / +3,999', () => {
  const r = donationSummary(200_000);
  assert.equal(r.credit.total, 143_999);
  assert.equal(r.gift, 60_000);
  assert.equal(r.netBenefit, 3_999);
});

test('2,000만 원 클램프', () => {
  assert.equal(donationSummary(25_000_000).donation, 20_000_000);
});

test('연금저축 600만 / 합산 900만 한도', () => {
  assert.equal(pensionEligible(9_000_000, 0).total, 6_000_000);
  assert.equal(pensionEligible(2_000_000, 8_000_000).total, 9_000_000);
});

test('총급여 경계 5,500만 원', () => {
  assert.equal(pensionRate(55_000_000), 16.5);
  assert.equal(pensionRate(55_000_001), 13.2);
});

test('카드 문턱 25%', () => {
  assert.equal(cardThreshold(50_000_000), 12_500_000);
});
```

- 모든 계산 함수는 경계값(0, 구간 상한, 2,000만 원, 5,500만 원) 테스트를 가진다.
- `node --test` 출력에 실패 0건이어야 한다.
- 테스트를 통과시키기 위해 기대값을 바꾸지 말 것. 계산이 틀렸으면 계산을 고친다.

---

## 7. 문구·카피 규칙

- 존댓말(해요체). 짧은 문장. 한 문단 2줄 이내.
- 숫자는 항상 `약`, `추정`, `기준` 중 하나로 한정한다. 단정 금지.
- 금지 표현: "무조건 환급", "확정", "최대 ○○만 원 보장", "세금 0원", "전문가 추천".
- 허용 표현: "세금이 약 ○○만 원 줄어요", "결정세액 한도 내에서", "참고용 시뮬레이션".
- 필수 고지 7종(`SPEC.md` §8)은 **삭제·축약 금지**. 문구를 다듬어도 법적 의미(한도, 이월 불가, 주소지 불가, 마감일)를 빼지 않는다.
- 결과 카드의 "절세"와 "환급"을 구분한다. 환급은 기납부세액이 충분할 때만 같아진다.
- 20만 원 초과가 순손실이라는 문장을 빼지 않는다. 이 도구의 신뢰가 여기에 있다.

---

## 8. SEO·성능 체크리스트

커밋 전 확인:

- [ ] `<title>` 60자 이내, `meta description` 80~155자, 키워드 3개 자연 포함
- [ ] `canonical`, `og:title/description/image/url`, `twitter:card`
- [ ] H1 1개, H2 섹션별 1개, 이미지 `alt`
- [ ] FAQ 본문과 `FAQPage` JSON-LD 문구 일치
- [ ] `WebApplication` JSON-LD 유효
- [ ] `robots.txt` + `sitemap.xml` + `lastmod`
- [ ] 초기 JS < 30KB(gzip), 웹폰트 0, 이미지 0(OG 제외)
- [ ] 광고 슬롯 `min-height` 예약, 승인 전 `display:none`
- [ ] 애드센스 실제 ID·키를 커밋하지 않음(플레이스홀더만)

---

## 9. 완료 정의 (Definition of Done)

아래가 모두 참일 때만 "완료"로 보고한다.

1. `node --test` 통과(실패 0).
2. `SPEC.md` §10.1 기능 체크리스트 전항목 확인.
3. 375 / 768 / 1280 폭에서 레이아웃·가로 스크롤 없음.
4. Lighthouse 모바일 SEO 100, Accessibility ≥ 95, Performance ≥ 90.
5. Rich Results Test에서 FAQPage 오류 0.
6. 고지 7종과 "20만 원 초과 순손실" 문장이 화면에 노출.
7. 새로고침 복원·초기화 동작.
8. 커밋 메시지에 변경 요약과 테스트 결과 포함.

---

## 10. 배포

- GitHub Pages, `main` 브랜치 루트(`/`) 서빙. 빌드 스텝 없음.
- 배포 URL: `https://rejoice0809.github.io/product-work/`
- `canonical`·OG URL은 실제 배포 URL과 일치해야 한다. 커스텀 도메인을 붙이면 네 곳(canonical, og:url, sitemap, JSON-LD url)을 함께 수정.
- 애드센스 발행자 ID는 배포 시 `<head>`의 플레이스홀더를 치환하거나, 별도 배포 스크립트로 주입한다. 저장소에는 넣지 않는다.
- 배포 후 375px 실기기(또는 DevTools)에서 1회 스모크 테스트: 입력 → 결과 → 링크 → 광고 영역.

---

## 11. 커밋·브랜치

- `main` 직접 커밋 허용. 기능 단위로 작게 커밋한다.
- Conventional Commits: `feat:`, `fix:`, `docs:`, `test:`, `style:`, `refactor:`, `chore:`
- 예: `feat: 고향사랑기부 10만·20만 비교표 구현`
- 본문에 계산 근거(`SPEC §5.1`)와 테스트 결과(`node --test 16 passed`)를 적는다.
- 이 저장소는 **공개**다. 커밋·이슈·PR에 개인정보, 계정, 키, 실제 광고 ID를 남기지 않는다.

---

## 12. 하지 말 것

- 로그인, 회원가입, 서버, DB, 결제, 외부 API 추가
- 사용자의 입력값을 어디론가 전송하거나 분석 스크립트 삽입
- 세무 판단을 단정하는 카피("이렇게 하면 무조건 유리")
- 법령·공제율을 근거 없이 바꾸기(반드시 `SPEC.md` 변경 이력 + 테스트 갱신)
- 필수 고지 문구 삭제·숨김(접기 처리도 금지, 1~4번은 항상 보이게)
- 애드센스 ID·API 키·개인정보 커밋
- 테스트 없이 계산 로직 변경
- 라이브러리 도입으로 번들 크기 늘리기

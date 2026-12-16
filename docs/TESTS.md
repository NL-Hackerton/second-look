# Second Look: unit tests

The app's source code is in `source/app/` of the public repository. This page lists every unit test by name so the scope of the test suite can be read at a glance. It was generated from the Vitest JSON report (`npx vitest run --reporter=json` in `app/`), run on 2026-12-17 at engine revision `02db79d`.

**Result: 288 of 288 tests passed in 16 files** (0 failed, 0 skipped).

Tests that loop over inputs (for example every sample message, link or hostile payload) appear once per input. Titles that quote a sample message are shortened in the test itself. Classifier accuracy, OCR error rate, accessibility and load time are measured separately in [EVALUATION.md](EVALUATION.md).

| File | What it covers | Tests |
|---|---|---:|
| `src/App.test.tsx` | App shell (React Testing Library in jsdom): the Check → Practice flow, languages, settings, share links, screenshot upload | 9 |
| `src/theme.test.ts` | Color contrast of both themes | 2 |
| `src/gym/bank.test.ts` | Practice drill bank: coverage per language, annotation validity, safe links and numbers | 10 |
| `src/gym/defang.test.ts` | Defanging a checked message into a drill | 34 |
| `src/gym/grading.test.ts` | Grading a drill answer | 11 |
| `src/gym/mastery.test.ts` | Per-tactic Leitner schedule and local progress | 11 |
| `src/engine/analyze.test.ts` | Rule engine, evidence spans and risk fusion | 67 |
| `src/engine/explain.test.ts` | Tactic taxonomy, explanations, safe action and reporting channels | 9 |
| `src/engine/links.test.ts` | Link and phone-number checks | 21 |
| `src/llm/explain.test.ts` | Output guards of the optional LLM rewording (off by default) | 18 |
| `src/model/band.test.ts` | Classifier score bands shown to the user | 2 |
| `src/model/client.test.ts` | Classifier Web Worker client | 3 |
| `src/practice/selection.test.ts` | Turning tapped words into marked phrases | 3 |
| `src/ocr/cleanup.test.ts` | Screenshot OCR cleanup (messenger chrome, wrapped lines) | 42 |
| `src/share/drillLink.test.ts` | Family share links: round trip and hostile payloads | 42 |
| `src/i18n/strings.test.ts` | UI strings and language detection | 4 |
| **All** | | **288** |

## `src/App.test.tsx` (9)

**Second Look app**

- checks a sample instantly, then turns it into a practice drill
- switches the whole interface to Korean and Spanish
- applies text size and high contrast settings
- asks for a message when the box is empty
- shows the caution line and the model note, and cuts very long input with a notice
- builds a family share link on the Practice screen
- opens a drill sent by family only after the user asks
- refuses a damaged family link
- offers screenshot upload and rejects a dropped file that is not an image

## `src/theme.test.ts` (2)

**color contrast (WCAG 2.2 AA)**

- default theme meets the minimum ratios
- high theme meets the minimum ratios

## `src/gym/bank.test.ts` (10)

**drill bank**

- en: has 20+ drills, 4+ legitimate, every tactic in 2+ drills
- en: annotations do not overlap and cover whole words
- ko: has 20+ drills, 4+ legitimate, every tactic in 2+ drills
- ko: annotations do not overlap and cover whole words
- es: has 20+ drills, 4+ legitimate, every tactic in 2+ drills
- es: annotations do not overlap and cover whole words
- has unique IDs
- uses only non-resolvable link hosts
- uses only fictional phone numbers
- rejects malformed drills

## `src/gym/defang.test.ts` (34)

**defang**

- removes every original URL, email and phone: E-ZPass Final Notice: You have an unpaid
- removes every original URL, email and phone: Grandma it's me, your grandson. I'm in t
- removes every original URL, email and phone: This is Officer Daniels from the IRS. Th
- removes every original URL, email and phone: Wells Fargo Fraud Alert: your account ha
- removes every original URL, email and phone: Microsoft Security Alert: your computer 
- removes every original URL, email and phone: Your verification code is 482913. It exp
- removes every original URL, email and phone: Hi Mom, landed safely. Dinner at our pla
- removes every original URL, email and phone: 엄마 나 폰 액정이 깨져서 수리 맡겼어. 이 번호로 문자해. 급하게 결제
- removes every original URL, email and phone: 서울중앙지방검찰청 수사관입니다. 고객님 명의가 도용되어 대포통장 범죄에 
- removes every original URL, email and phone: \[국제발신\] CJ대한통운: 고객님의 택배가 주소 불명으로 반송될 예정입니
- removes every original URL, email and phone: \[Web발신\] 해외결제 승인 1,280,000원 (주)글로벌몰. 본인 결
- removes every original URL, email and phone: \[정부지원\] 서민 저금리 대환대출 한도 승인 안내. 신용등급 무관 최대 
- removes every original URL, email and phone: \[부고\] 故 김OO님께서 별세하셨기에 삼가 알려드립니다. 장례식장 안내:
- removes every original URL, email and phone: \[Web발신\] 인증번호 \[492817\]를 입력해주세요. 타인에게 절대 알
- removes every original URL, email and phone: 엄마 오늘 저녁에 집에 갈게. 반찬 뭐 사 갈까?
- removes every original URL, email and phone: Hola mamá, he cambiado de número, se me 
- removes every original URL, email and phone: Correos: su paquete está retenido en adu
- removes every original URL, email and phone: BBVA: hemos detectado un acceso no autor
- removes every original URL, email and phone: SAT: tiene un adeudo pendiente y se ha i
- removes every original URL, email and phone: Tenemos a su hija, está secuestrada. Si 
- removes every original URL, email and phone: Tu código de verificación es 381920. No 
- removes every original URL, email and phone: Hola mamá, ya llegué a casa. El domingo 
- removes every original URL, email and phone: Dear John Smith, your PayPal account is 
- removes every original URL, email and phone: 김민수님, 신한은행입니다. 대출 승인 3,000,000원. https:/
- removes every original URL, email and phone: Estimado Juan Pérez, su cuenta BBVA será
- `removes every original URL, email and phone: USPS: package held. Visit http://203.0.1`
- `removes every original URL, email and phone: [국제발신] 고객님 택배 주소불명. 앱 설치 https://cjlogis`
- masks names, account numbers and alters amounts
- keeps the deceptive look of links on reserved hosts
- keeps the lesson-bearing phone prefix
- remaps spans so unchanged evidence still points at the same words
- remaps a span that follows a length-changing replacement
- is deterministic for the same text and seed
- marks low-risk messages as legitimate drills without spans

## `src/gym/grading.test.ts` (11)

**rangesMatch**

- accepts a tap on one word inside a span
- rejects a selection of the whole message
- rejects a barely touching selection

**gradeDrill**

- scores a perfect answer as 1
- counts spotted tactics, missed tactics and false flags with overlap tolerance
- groups phrases by tactic and counts a tactic once
- gives half credit for the right spot with the wrong tactic
- keeps the label of a false flag
- rewards leaving a legitimate message unflagged
- writes feedback in the drill language

**tokenRanges**

- returns word ranges without surrounding punctuation and keeps URLs whole

## `src/gym/mastery.test.ts` (11)

**recordResult**

- promotes found tactics and resets missed ones to box 1
- updates a tactic once per drill however many phrases it has
- moves a tactic down one box when the right spot gets another label
- demotes a tactic the user applied to normal text
- tracks over-flagging on legitimate drills and recent IDs
- does not mutate the previous state

**persistence**

- round-trips through an injected store
- falls back to a fresh state for missing or corrupt data

**nextDrill**

- emphasizes drills with the weak tactic
- still includes legitimate drills
- filters by language and avoids recent drills

## `src/engine/analyze.test.ts` (67)

**analyze on realistic samples**

- has at least 5 en samples including a legitimate one
- en-toll: flags the scam
- en-grandparent: flags the scam
- en-irs-giftcard: flags the scam
- en-bank-alert: flags the scam
- en-tech-support: flags the scam
- en-legit-otp: stays low for a legitimate message
- en-legit-family: stays low for a legitimate message
- has at least 5 ko samples including a legitimate one
- ko-family: flags the scam
- ko-prosecutor: flags the scam
- ko-parcel: flags the scam
- ko-approval: flags the scam
- ko-loan: flags the scam
- ko-obituary: flags the scam
- ko-legit-otp: stays low for a legitimate message
- ko-legit-family: stays low for a legitimate message
- has at least 5 es samples including a legitimate one
- es-family: flags the scam
- es-correos: flags the scam
- es-bank: flags the scam
- es-sat: flags the scam
- es-kidnap: flags the scam
- es-legit-otp: stays low for a legitimate message
- es-legit-family: stays low for a legitimate message

**lexicon coverage of common scripts**

- en: payment\_request in "Go to the store and buy three prepaid Visa cards."
- en: payment\_request in "Your grandson needs you to post his bond today."
- en: payment\_request in "Deposit the cash at the nearest Bitcoin ATM."
- en: secrecy\_isolation in "Do not discuss this with your family or your bank."
- en: secrecy\_isolation in "This call is strictly confidential."
- en: secrecy\_isolation in "Please remain on the line while we connect you."
- en: link\_or\_app\_install in "Install ScreenConnect so we can fix it."
- ko: payment\_request in "편의점에서 구글플레이 카드 사서 핀번호 찍어 보내줘"
- ko: payment\_request in "보석금 500만원을 오늘 안에 입금하셔야 합니다"
- ko: payment\_request in "가까운 비트코인 ATM에 현금을 넣으세요"
- ko: secrecy\_isolation in "가족이나 은행과 상의하지 마세요"
- ko: secrecy\_isolation in "통화를 계속 유지하세요"
- ko: link\_or\_app\_install in "팀뷰어를 받아 주세요"
- es: payment\_request in "Compre dos tarjetas de prepago y envíeme los códigos."
- es: payment\_request in "Debe pagar la fianza hoy para que su hijo salga."
- es: payment\_request in "Ingrese el efectivo en un cajero de bitcoin."
- es: secrecy\_isolation in "No hable de esto con nadie."
- es: secrecy\_isolation in "Permanezca en la línea, por favor."
- does not treat routine nouns as payment demands or prizes

**analyze on the hand-annotated drill bank**

- raises risk for every scam drill and stays low for every legitimate drill

**evidence spans**

- are UTF-16 offsets into the original text
- stay correct after astral characters (emoji take two UTF-16 units)
- never overlap within the same tactic after merging
- mergeSpans unions overlapping spans of one tactic and keeps the max weight
- toSegments covers the whole text without gaps
- excludes lexicon hits inside URLs and email addresses

**safety advice in legitimate messages**

- drops "never share this code" from evidence
- still flags a request to read the code back

**scoring refinements**

- does not treat a prize value as a request for money
- flags a foreign premium-rate number quoted without its country code
- does not read "sin embargo" (however) as a seizure threat
- keeps a routine Korean card approval notice low
- matches a phrase that an SMS client wrapped onto two lines
- keeps a Korean one-time code delivery low, also with a confident classifier

**detectLang**

- detects Korean, Spanish and English
- treats a Korean text with an English brand name as Korean

**fuseRisk**

- uses the rule score alone when no model score is available
- weights the stronger signal more when the classifier counts
- lets a very confident classifier raise risk alone in English and Spanish only
- lets the classifier strengthen rule evidence in every language
- never lowers the rule risk
- is applied by analyze when a model score is passed

## `src/engine/explain.test.ts` (9)

**taxonomy**

- defines every text field for every tactic and language
- has lexicon coverage for every tactic in every language

**explanations**

- quote the evidence span in the message language
- shortens long evidence
- describe link flags for suspicious links

**doThisNow**

- prioritizes irreversible actions
- gives a general check when risk is low

**reportingResources**

- lists the verified national contacts per country
- localizes descriptions

## `src/engine/links.test.ts` (21)

**inspectUrl flags**

- `https://bit.ly/3xYz`
- `https://han.gl/AbCd`
- `http://192.168.10.4/login`
- `https://xn--pypal-4ve.com/`
- `https://paypa1.com/signin`
- `https://amaz0n-orders.com/`
- `https://wellsfargo.com.secure-login.xyz/`
- `https://usps-redelivery.top/track`
- `https://cj-logistics.example.invalid/addr`
- `https://nonghyup-app.cc/nh.apk`
- `https://correos-aduana.example.invalid/pago`
- marks official brand domains without risk flags
- reports the registrable domain

**extractLinks**

- finds URLs with offsets and trims trailing punctuation

**confusable helpers**

- maps look-alike characters to a skeleton
- computes edit distance

**extractPhones**

- splits comma-separated Korean numbers and flags 070
- flags Korean international dialing prefixes
- flags Caribbean one-ring numbers and premium rate
- accepts Latin American numbers for Spanish without flags
- skips amounts, dates and numbers inside excluded ranges

## `src/llm/explain.test.ts` (18)

**plain-words prompt**

- contains the tactics and quotes, never the links or long numbers

**plain-words validation**

- accepts a grounded explanation
- discards: url (This message rushes you with a deadline …)
- discards: url (This message rushes you with a deadline …)
- discards: phone (This message rushes you with a deadline …)
- discards: number (This message rushes you with a deadline …)
- discards: number (This message rushes you with a deadline …)
- discards: contradiction (This message looks safe and you can rela…)
- discards: contradiction (It is not a scam, just a reminder from y…)
- discards: empty (   …)
- discards: too\_long (This message rushes you with a deadline …)
- discards: repetition (These signs point to a scam. These signs…)
- discards: language (이 메시지는 서두르게 만듭니다. 상품권을 사라고 합니다. 가족과 먼저 상…)
- discards: unsafe\_advice (The message rushes you with a deadline. …)
- discards: unsafe\_advice (The message rushes you with a deadline. …)
- discards a certain-scam claim when the risk is low
- checks Korean and Spanish outputs too
- counts outcomes in memory

## `src/model/band.test.ts` (2)

**model score bands**

- uses the 0.5 and 0.89 cut points from ml/RESULTS.md
- never shows a percentage or a certainty

## `src/model/client.test.ts` (3)

**ClassifierClient**

- reports progress, then classifies once ready
- a request made while loading resolves to null if the model turns out to be missing
- is unavailable without Worker support

## `src/practice/selection.test.ts` (3)

**tapped words to selections**

- joins neighboring words with the same label into one phrase
- continues a phrase label from a marked neighbor and finds the run
- a tapped phrase is graded as found

## `src/ocr/cleanup.test.ts` (42)

**isNoiseLine**

- drops 오후 3:12
- drops 오늘 오후 3:12
- drops 1 오후 3:12
- drops 2026년 12월 16일 수요일
- drops 12월 16일 (화)
- drops 3:12 PM
- drops Today 3:12 PM
- drops Yesterday
- drops Mon, Dec 15, 3:12 PM
- drops Hoy, 15:12
- drops Ayer 3:12 p. m.
- drops 15 de diciembre de 2026
- drops Delivered
- drops Read 3:12 PM
- drops Leído
- drops 읽음
- drops Text Message • Today 3:12 PM
- drops Text Message
- drops Mensaje de texto
- drops 문자 메시지
- drops 9:41 5G 87%
- drops 9:41 56 87%
- drops \< ©
- drops \|
- drops W,
- keeps Pay $3.50 today
- keeps Read the attached notice
- keeps Delivered to your door at 3:12 PM, signed by J.
- keeps 오후 3시까지 입금하세요
- keeps Hoy vence tu factura
- keeps Call 555-0123
- keeps 12
- keeps SMS code: 482913
- keeps 네
- keeps Hi

**cleanOcrText**

- removes messenger chrome and re-flows wrapped bubble lines
- keeps separate bubbles as paragraphs and strips trailing Korean times
- strips bubble-edge bars and normalizes spaces, leaving message text unchanged
- rejoins a link wrapped across lines without adding a space
- joins blocks split inside a link or a sentence, and reads a lone bar before a word as "I"
- returns an empty string for chrome only

**ocrLanguages**

- puts the UI language first and adds English

## `src/share/drillLink.test.ts` (42)

**family share links: round trip**

- carries bank drills in every language (re-defanged on receipt, so amounts may shift)
- carries a drill made from a checked message, still defanged and gradable
- builds the link from origin and path only, with the payload in the fragment
- keeps "+" characters (URLSearchParams would turn them into spaces)
- refuses to build a link that would be too long

**family share links: hostile payloads**

- accepts the minimal valid forged payload (control case)
- rejects empty
- rejects null
- rejects not lz-string
- rejects characters outside the alphabet
- rejects not JSON
- rejects JSON array
- rejects wrong version
- rejects missing version
- rejects extra top-level key
- rejects \_\_proto\_\_ key
- rejects no drills
- rejects too many drills
- rejects drill is a string
- rejects extra drill key
- rejects unknown language
- rejects empty text
- rejects whitespace text
- rejects text too long
- rejects text not a string
- rejects bad difficulty
- rejects isScam as boolean
- rejects span past the end
- rejects negative span
- rejects reversed span
- rejects fractional span
- rejects unknown tactic
- rejects span as object
- rejects too many spans
- rejects scam without spans
- rejects legitimate with spans
- rejects span on whitespace only
- rejects an oversized link before decompressing it
- rejects a payload that decompresses to more than the JSON limit
- defangs real-looking links and numbers again on receipt
- replaces hidden and reordering characters without moving spans
- treats markup as plain text

## `src/i18n/strings.test.ts` (4)

**UI strings**

- every language has every key, non-empty, with the same placeholders
- fills placeholders

**language and country detection**

- picks the first supported browser language
- uses the region subtag for reporting resources, else the language

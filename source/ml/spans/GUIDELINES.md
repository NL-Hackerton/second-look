# Annotation guidelines: manipulation tactics in text messages

You will read real text messages (SMS and messenger notifications) and mark the phrases that carry a manipulation tactic. Two annotators label every message independently; their agreement and the phrases both of them marked become the reference for evaluating an automatic detector.

## Before you start

- Work alone. Do not discuss messages with the other annotator until both of you have submitted.
- Do not run the messages through any tool, app or model, and do not look at detector output. Judge from the text only.
- Annotate only languages you read fluently. Batches are per language (`en`, `ko`, `es`).
- The batches do not say which messages are scams. Some are, some are legitimate. Mark what the text says, not what you guess about the sender.
- Placeholders such as `[TEL_NO]`, `[NAME]`, `[ACCOUNT_NO]`, `***` and `<fone no>` replace personal data. Treat them as the value they stand for.
- The Spanish messages are machine translations of English messages and can read awkwardly or keep English words. Annotate them as written.
- The Korean and Spanish texts are licensed for non-commercial evaluation only. Do not copy them anywhere else.

## The eight tactics

Use exactly these IDs. Names and definitions are the ones the detector uses; the Korean and Spanish wording is given for annotators of those languages.

| ID | Name | Definition |
|---|---|---|
| `urgency` | Urgency · 긴급성 압박 · Urgencia | A deadline or threat that pushes you to act right now. / 지금 당장 행동하라고 마감이나 불이익으로 몰아붙입니다. / Un plazo o una amenaza que te empuja a actuar ya. |
| `authority_impersonation` | Pretending to be an authority · 기관·회사 사칭 · Suplantación de autoridad | The sender claims to be a government agency, bank, delivery company, or tech support. / 검찰·경찰·금감원·은행·택배사·카드사 등 믿을 만한 기관인 척합니다. / El remitente dice ser un organismo público, un banco, una paquetería o soporte técnico. |
| `payment_request` | Request for money · 송금·결제 요구 · Petición de dinero | Asks you to pay, transfer, or buy gift cards, crypto, or wire money. / 계좌이체, 상품권, 가상자산, 현금 전달 등으로 돈을 보내라고 합니다. / Te pide pagar, transferir o comprar tarjetas regalo, criptomonedas o enviar dinero. |
| `secrecy_isolation` | Keep it secret · 비밀 유지·고립 · Secreto y aislamiento | Tells you not to tell family, the bank, or anyone else. / 가족이나 은행 직원에게 말하지 말라고 하거나 혼자 있게 만듭니다. / Te dice que no lo cuentes a tu familia, al banco ni a nadie. |
| `link_or_app_install` | Link or app install · 링크 클릭·앱 설치 유도 · Enlace o instalar app | Pushes you to tap a link, install an app, or let someone control your device. / 링크를 누르거나 앱을 설치하게 하거나 원격제어를 허락하게 합니다. / Te empuja a abrir un enlace, instalar una app o dejar que controlen tu dispositivo. |
| `credential_request` | Asking for codes or passwords · 개인정보·인증번호 요구 · Pide claves o códigos | Asks for a password, PIN, verification code, card number, or ID number. / 비밀번호, 인증번호, 카드번호, 주민등록번호, 신분증 사진 등을 요구합니다. / Pide una contraseña, PIN, código de verificación, número de tarjeta o de identidad. |
| `prize_or_too_good` | Too good to be true · 당첨·고수익 미끼 · Demasiado bueno para ser verdad | Promises a prize, refund, low-interest loan, or easy profit. / 당첨, 환급금, 저금리 대출, 고수익 투자 같은 이득을 약속합니다. / Promete un premio, un reembolso, un préstamo barato o ganancias fáciles. |
| `emotional_hook` | Emotional hook · 감정 자극·가족 사칭 · Gancho emocional | Uses fear, love, or sympathy, such as a family member in trouble or a romance. / 가족이 곤란하다거나 부고·청첩장, 연애 감정처럼 두려움과 정을 건드립니다. / Usa el miedo, el cariño o la compasión: un familiar en apuros o un romance. |

### Deciding between close tactics

- A deadline, a time limit or a threatened loss or penalty ("valid 12 hours", "your account will be suspended", "반송됩니다") is `urgency`. Appeals to relationships, family events, romance or pity are `emotional_hook`.
- `authority_impersonation` is the claim of who is writing: the organization or role named as the sender or speaking voice ("[CJ대한통운]", "Vodafone customer services", "Policía Nacional"). A brand mentioned only as a product ("a Nokia phone") is not a claim of identity.
- `payment_request` needs an instruction to pay, transfer or buy. Fine print that only states a cost ("150p/msg", "£1.50/week") is not a request.
- `link_or_app_install` covers the link itself and instructions to open, download or install. A phone number to call is not a link.
- `credential_request` covers requests to type, send or confirm personal data, codes, card or ID numbers. "Confirm your address" on a fake delivery page counts when the message asks for the details.
- A legitimate message can contain a tactic (a real bill with a due date contains `urgency`). Mark it all the same. Many legitimate messages will have no spans.

## How to mark spans

1. **Minimal phrase.** Mark the shortest contiguous stretch of text that still carries the tactic on its own, usually 1 to 8 words (in Korean, one to a few 어절). Not the whole sentence, unless the whole sentence is needed.
2. **Verbatim quote.** Copy the characters exactly as they appear: same case, spacing, spelling mistakes, emoji and symbols. No ellipses, no corrections, no added quotation marks. Leave out leading and trailing spaces and sentence-final punctuation ("URGENT", not "URGENT! ").
3. **Unique quote.** The quote is located at its first occurrence in the message. If you mean a later repetition of the same words, extend the quote with neighbouring words until it is unique.
4. **One tactic per span.** If one phrase carries two tactics, split it into the sub-phrases that carry each one ("Urgent" → `urgency`, "your £900 prize" → `prize_or_too_good`). If it cannot be split, choose the tactic that dominates.
5. **Several spans allowed.** Mark every distinct phrase that carries a tactic, including several phrases for the same tactic. Do not mark the same words twice with the same tactic.
6. **Zero spans allowed.** If nothing in the message fits a definition, submit it with an empty list.
7. **URLs.** Quote the URL exactly as written (the whole token, without surrounding brackets).

## Output format

One JSON object per line (JSON Lines, UTF-8), one line for every message in your batches, including messages with no spans:

```json
{"id": "en-uci-L1234", "spans": [{"quote": "URGENT", "tactic": "urgency"}, {"quote": "you have won a £900 prize", "tactic": "prize_or_too_good"}]}
{"id": "en-uci-L5678", "spans": []}
```

- `id`: copied from the batch.
- `spans`: list of `{"quote", "tactic"}`; `tactic` is one of the eight IDs above.
- Name the file `annot_A.jsonl` (annotator A) or `annot_B.jsonl` (annotator B) and put all your languages in it.

## Checklist before submitting

- Every message from your batches has exactly one line.
- Every quote can be found with copy and paste in its message.
- Every tactic is one of the eight IDs, spelled exactly.
- You did not consult the other annotator, the detector or any tool.

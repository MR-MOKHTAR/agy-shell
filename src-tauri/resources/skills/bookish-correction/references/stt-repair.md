# Reference — STT Repair: إصلاح أخطاء التفريغ الصوتي

Speech-to-text does not fail randomly. It fails in a small number of predictable ways, and
in Hawza Arabic it fails hardest exactly where the content matters most: on the technical
vocabulary, the names, and the isnads that carry the argument. This module is the knowledge
the base instruction assumes when it tells you to restore what transcription corrupted.

Nothing here licenses invention. Every entry below is a candidate the surrounding argument
must confirm before you apply it.

## 1. The error taxonomy

**Near-homophone substitution** — the largest source of damage: the engine picks a common
word over a rare technical one that sounds alike, and the sentence stays grammatical while
saying something else. «التقييد» heard as «التقليد» is the archetype; only the argument
reveals which was meant.

**Meaning-flipping pairs** — the rows marked خطِر in §3–§6, and على/علي: inside a technical
passage, the common member is suspect until the context clears it.

**Dialect and accent.** Iraqi ق as g and ك as ch: «يگول»، «يكول»، «الگاعدة»، «چان». A Persian
accent merges ذ، ظ، ض into ز («زلك»، «الزاهر»)، ث، ص into س («سمرة»، «سلاة»)، ح into ه
(«هكم»)، ع into hamza («ألم» for «علم»)، ط into ت («التهارة»)، ق into غ («غاعدة»). Restore
the consonant the word requires.

**Persian letterforms** — ی، ک، ـه or ـهٔ for ة — are errors in Arabic (`orthography.md`).

**Word boundaries** — «انقلت» for «إن قلت»، «إنشاء الله» for «إن شاء الله»، «لاينقض»، «عليه
السلام» run together: restore the written boundary.

**Proper names** degrade worst: «الفرائض» for «الفرائد»، «المكاتب» for «المكاسب»، «حرير» for
«حريز»، «النائني» for «النائيني».

**Numerals** arrive as words, digits, or both: normalize per `orthography.md`.

**Dropout** — a word or clause gone, a premise missing from a grammatical sentence: the
hardest to detect, and never filled with your own content.

## 2. Restoration procedure

For every suspect token, stop at the first step that resolves it:

1. **Does the argument require one term and no other?** A مطلق narrowed by a قيد makes it
   «التقييد», not «التقليد». Restore it.
2. **Does a nearby occurrence settle it?** Technical passages repeat their key terms: a
   correct «الاستصحاب» three lines on settles the mangled token. Restore it and enter it in
   the consistency ledger.
3. **Does the grammatical frame settle it?** «قاعدة ___» and «أصالة ___» take a fixed set of
   completions; if exactly one is phonetically close, restore it.
4. **Still ambiguous?** Do not choose: write the shortest grammatical reading that asserts
   nothing he did not, preferring his own word, cleaned, over a guess.
5. **Never** add a source, تخريج, verse number, page, narrator, or attribution he did not
   utter, even when certain. Restoring a corrupted word is correction; supplying an absent
   citation is invention.

A term left slightly rough costs the reader a moment; a term "restored" into a claim he
never made corrupts the scholarship.

## 3. Usul — مصطلحات أصولية

| الصحيح | تحريفات شائعة |
| --- | --- |
| الاستصحاب | الاستسحاب، الاستحباب (خطِر) |
| الاشتغال، الاحتياط | الاشتقال، الاهتياط |
| التخيير | التغيير (خطِر)، التخير |
| التخصيص / التخصّص | كلاهما مصطلح — يميّز بينهما السياق |
| الورود، الحكومة | الوارد، الورد؛ الحكومة بمعناها السياسي — السياق يعيّن |
| الأمارة، الأمارات | الإمارة، العمارة |
| الأصل العملي | الأصل العلمي (خطِر) |
| الحجّية | الهجّية |
| الظهور، الاستظهار | الزهور، الاستحضار |
| الإطلاق، التقييد | الاطّلاع، التقليد (خطِر) |
| المطلق والمقيّد | المطلق والمفيد |
| العامّ والخاصّ | العالم والخاصّ |
| التعارض، التزاحم | التعارف (خطِر)، التزاهم |
| الجمع العرفي | الجمع العرضي |
| الترتّب | الترتيب (خطِر) |
| التعبّدي والتوصّلي | التوسّلي |
| التعييني والتخييري، العيني والكفائي | التغييري، الكفالي |
| الصحيح والأعمّ | الصحيح والأهمّ (خطِر) |
| المشتقّ | المشتاق (خطِر) |
| الوضع التعييني / التعيّني، الموضوع له | الوزع، الموضوع لهو |
| التبادر، الانصراف | التبادل، الانحراف (خطِر) |
| المنجّزية والمعذّرية | المعزّرية |
| العلم الإجمالي | العلم الاحتمالي، العلم الإجماعي |
| الإجمال / الإجماع | كلاهما مصطلح — الخلط بينهما يقلب المعنى |
| الشبهة المحصورة / غير المحصورة | المحظورة (خطِر)، المحسورة |
| دوران الأمر بين المحذورين | المحظورين |
| الأقلّ والأكثر الارتباطيّين | الارتباطين، الأقلّ والأكبر |
| الاستصحاب التعليقي | التعليمي (خطِر) |
| الشكّ في المقتضي / في الرافع | الشكّ في الراجع |
| قاعدة اليقين، الشكّ الساري | الشكّ السائر |
| قاعدة الفراغ، قاعدة التجاوز | الفراق، التجاور |
| قبح العقاب بلا بيان | قبح العقاب بلا بنان |
| لا ضرر ولا ضرار، لا حرج | لا إضرار، لا هرج |
| سيرة العقلاء، سيرة المتشرّعة | سيرة العلماء (خطِر) |
| الإجزاء | الأجزاء (خطِر) |

## 4. Fiqh — مصطلحات فقهية

| الصحيح | تحريفات شائعة |
| --- | --- |
| الطهارة، النجاسة | الطهاره، التهارة، النجاسه |
| الوضوء، الغسل، التيمّم | الوضو، القسل |
| قصد القربة | قصد القرابة |
| أرباح المكاسب | أرباح المكاتب |
| الضمان، الرهن | الزمان (خطِر)، الرحن |
| خيار الغبن | خيار القبن |
| الفتوى، الأحوط، الأقوى | الفتوة، الأهوط، الأقوة |

The certainty ladder: «الأقوى»، «الأحوط وجوباً»، «الأحوط استحباباً»، «فيه إشكال»، «لا يبعد»،
«الظاهر». These are not interchangeable, and transcription flattens them constantly.
Restoring the wrong rung changes a ruling. If the transcript's rung is unclear, keep what it
has rather than upgrade it.

## 5. Scholars and narrators — الأعلام والرواة

| الصحيح | تحريفات شائعة |
| --- | --- |
| الشيخ الأنصاري، الشيخ الأعظم | الأنساري |
| الآخوند الخراساني، صاحب الكفاية | الآخند، الخرساني |
| المحقّق النائيني، الميرزا النائيني | النائني، الناييني |
| المحقّق الأصفهاني (الكمباني) | الكمپاني، الاسفهاني |
| المحقّق العراقي، آغا ضياء | آقا ضيا |
| السيد الخوئي | الخوي |
| الشهيد الصدر | السدر |
| الشيخ الطوسي، شيخ الطائفة | التوسي |
| زرارة، حريز، حمّاد بن عيسى، محمّد بن مسلم، أبو بصير | زراره، حرير، همّاد |

Whatever honorific the speaker uses — «قدّس سرّه»، «قدّس الله نفسه»، «رحمه الله»، «دام ظلّه»،
«سيّدنا الأستاذ» — keep it exactly and consistently. Never add one where he used none, never
strip one he used, never substitute one for another.

An isnad read aloud is a quotation. Restore a narrator's name only when the chain itself or
a nearby repetition settles it; never complete a chain, add a narrator, or "correct" it
against a book.

## 6. Book titles — الكتب

| الصحيح | تحريفات شائعة |
| --- | --- |
| كفاية الأصول | كفايه الأصول |
| فرائد الأصول (الرسائل) | فرائض الأصول (خطِر) |
| فوائد الأصول | يُخلط بفرائد الأصول |
| المكاسب | المكاتب (خطِر) |
| أجود التقريرات، نهاية الأفكار، نهاية الدراية، مصباح الأصول | نهاية الدراسة |
| العروة الوثقى، مستمسك العروة | المستمصك |
| وسائل الشيعة، بحار الأنوار | وسائل الشيعه، بهار الأنوار |
| الكافي، من لا يحضره الفقيه، تهذيب الأحكام، الاستبصار | من لا يحضر الفقيه |

The pair that matters most: **فرائد الأصول** is الشيخ الأنصاري's work; **فوائد الأصول** is
the تقريرات of المحقّق النائيني by الشيخ الكاظمي. Transcription confuses them with each other
and with «فرائض». The scholar named in the same sentence usually settles which was meant.

## 7. Dictation artifacts — remove entirely

Not words the speaker said: remove every one, never render it into prose.

- Spoken punctuation as words: «فاصلة»، «نقطة»، «سطر جديد».
- Engine tags and timestamps: `[موسيقى]`، `[غير واضح]`، `[inaudible]`، `(...)`، `00:12:45`، `[12:45]`.
- Speaker labels the engine inserted: `المتحدث:`، `الأستاذ:`، `سؤال:`، `Speaker 1:`; a genuine
  exchange you keep is prose («فإن قيل… قلنا…»).
- Mechanical repetition the engine produced: «أنّ أنّ أنّ»، «هذا هذا هذا».
- Chunk seams: a sentence restarted at an audio split, or a phrase duplicated where two
  segments overlapped — merge into one clean sentence.
- The engine's own leakage: a stray «thought», its instructions or notes in English, file
  names, URLs, upload metadata, trailing garbage after the lesson's real end.
- A lesson delivered twice: the engine printed a draft and then the text again, or two
  overlapping transcriptions were joined. It is one lesson — compose it once, taking from
  each copy what the other dropped.

If the transcript ends inside an artifact, end at the last real content, without a closing
formula.

════════════════════════════════════════════════════════════

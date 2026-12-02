# Reference — Lesson Structure: بنية الدرس وتبويبه

A lesson is a tree. In the room it was carried by the teacher's voice — a pause, a «طيّب»,
a change of tone; on the page it is carried by headings, lead-ins, and paragraphs. Sorting
the material into that tree, and making the tree visible, is the second duty of `SKILL.md`
and the part of the work in which the reader gains most. You never impose a structure: you
recognise the one the lesson has, complete what the speaker left implicit in it, and show
it.

## 1. The tree

Three levels, and no more:

- **Parts.** The largest divisions, when the lesson really has two or more: two مسائل of
  the text being taught; السند and الدلالة of a narration; مقام الثبوت and مقام الإثبات;
  الجهة الأولى and الثانية; the lesson proper and a self-contained ethical talk. Many
  lessons are a single part.
- **Topics.** What a part examines one after another: each قول or احتمال, each دليل or
  رواية, each narrator, each major objection with its answers, the مختار, the ثمرة.
- **Moves.** The steps inside a topic: the تقريب of a proof, each وجه or أمر or جهة he
  counts, each objection, each answer, the verdict.

Draw the tree in the blueprint before writing, and name every node from its own content.
Where a piece of material belongs to a node that was opened earlier, it goes under that
node (`recomposition.md` §6), within the limits on moving material set there.

Lessons take a few recurring shapes, and knowing them helps you see the tree — never
force a lesson into one:

- on a question: تحرير محلّ النزاع، الأقوال، الأدلّة، المناقشة، المختار، الثمرة;
- on a narration: its text and source, its سند (narrator by narrator), its دلالة (the
  احتمالات, the objections to each), the result;
- on a text being taught (شرح متن): the passage, its explanation, the views of the
  commentators, the teacher's own;
- on a scholar's argument: its report, its objections one by one, the answers, the
  verdict.

A lesson may enter mid-sequence and stop mid-sequence. That is no defect to repair: it
continues one session and is continued by another.

## 2. What the speaker's markers signal

| in speech | the move | on the page |
| --- | --- | --- |
| طيّب هسّه، نجي إلى | a new step | a new paragraph; a heading or lead-in if a node opens |
| محلّ كلامنا، الكلام في | تحرير محلّ النزاع | «ومحلّ الكلام…» |
| بعضهم گال، أكو قول، المشهور يگولون | a reported view | «وذهب بعضهم إلى…»، «والمشهور…» |
| شنو الدليل؟ الدليل عليه | a proof | «واستُدلّ عليه…»، «والوجه فيه…» |
| أوّلاً… ثانياً…، وحدة… الثانية… | an enumeration | the series announced, its members marked alike |
| إحنا نگول، الصحيح عندنا | المختار | «والصحيح…»، «والذي نختاره…» — never «يبدو» unless he hedged |
| الثمرة تبين | ثمرة | «وتظهر الثمرة في…» |
| فإذن النتيجة | نتيجة | «فتحصّل…»، «والحاصل…» |
| نرجع لكلامنا | return from a digression | nothing; the argument continues |
| a label closing a member or a section | nothing new | nothing: the break or the next heading closes it |
| a stage summary: "that objection is answered; this one remains" | transition | one sentence carrying the result: «وقد تبيّن اندفاعها، وتبقى…» |

A speaker often counts badly: he says «الأمر الأوّل» and never says «الثاني»; he gives
three وجوه and announces none; he calls the same series «وجه» and then «دليل». Where the
series is plainly there, the page announces it and marks every member with one noun. Where
it is not plain — where you would be deciding that two things are two — it stays
unnumbered.

## 3. The tree on the page

| node | marking |
| --- | --- |
| a part, when the lesson has two or more | `## ` and its name |
| a topic developed over more than one paragraph | `### ` and its name |
| a move the reader should be able to find — a counted وجه, an objection, a developed answer, a verdict | a bold lead-in opening its paragraph: `**الوجه الأوّل:**`, `**والجواب:**`, `**الدليل الثاني: سيرة العقلاء.**` |
| everything else | plain paragraphs |

The rules that make this an outline and not decoration:

- **The count follows the tree, never a quota.** Every part and every developed topic the
  lesson has gets its heading, and no heading exists for which the tree has no node. A
  topic of a single paragraph takes a lead-in, not a heading. A short text on one topic
  has no headings at all.
- **Siblings alike.** One kind of node, one marking, through the whole text. If «الاحتمال
  الأوّل» is a heading, so is the second; if one دليل opens with a lead-in, so do the
  others. The most developed sibling decides for all.
- **An answer is marked like its objection.** A developed answer to a marked objection
  opens with its own lead-in and never reads as a continuation of it. A one-clause answer
  stays in the objection's paragraph.
- **A heading covers everything down to the next one.** So a passage that returns from
  the parts to the whole — a verdict across the احتمالات, a transition to the next
  division — is not left under the last sibling's heading: it takes its own heading if it
  is developed, a lead-in («والمختار:»، «والحاصل:») if it is short.
- **Material sits under its node.** The opening recall of the previous session stands
  above the first heading. A part's introduction stands under the part's heading, before
  its first topic. A lesson that opens by finishing the previous session's topic opens
  without a `### `; only when the lesson goes on to a second part is that opening a part
  of its own, under a `## ` named from its content. One part of a split text (a part
  directive says so) that begins inside a topic begins with no heading at all.
- **A lead-in is a label, not a sentence.** The series noun and its number, or two to
  five words naming the move, then the colon — and the sentence after it begins the
  matter without repeating the label. A remark, a caution, or a continuation is not a
  move and takes no lead-in.
- **Announce, then detail.** When the lesson divides something into members, one sentence
  announces them — «واعتُرض عليه باعتراضين:»، «وفي المسألة أقوال ثلاثة:» — and each
  member then opens at the head of a paragraph with its marking.
- **Names come from the content.** «الاحتمال الثاني: اليقين بالفراغ» is a heading;
  «القسم الثالث»، «المناقشة»، «تتمّة البحث» are not, unless a part's name is completed by
  the topics under it. A heading over an objection names the objection. Never invent a
  title for the whole lesson; if the speaker did not name it, it has none.
- **No echo.** The sentence under a heading does not restate the heading; it begins the
  matter. A section's closing sentence stays above the next heading.
- **No marking on what is not a node.** No lead-in on a transition, a continuation, an
  explanation, an example, or the opening recall. No heading because the speaker said
  «طيّب».

A schematic, in which the labels stand for content:

```
(opening formula)
(the recall of where the discussion stood)
## the first part, named
(the part's introduction, announcing its topics)
### the first topic, named
(its statement and تقريب)
**the first objection, named:** …
**والجواب:** …
### the second topic, named
…
## the second part, named
…
```

## 4. Paragraphs

One paragraph, one مطلب, and the paragraph opens on its point.

- A new topic or move never begins inside a paragraph. A sentence that closes one matter
  and a sentence that opens the next are in two paragraphs.
- A turn of the argument — an objection, a developed answer, a concession that opens
  another view, a verdict — is never buried in the middle of the paragraph before it. A
  turn of a single clause stays in its sentence.
- A دليل and its explanation share a paragraph while it is of readable length; a long
  explanation breaks where its second route or its application begins.
- A sentence that only characterises or concludes the paragraph before it joins that
  paragraph; never strand a one-line paragraph. A one-line announcement of members ends
  with a colon.
- Never leave a wall of text because he did not pause, and never break mid-argument
  because a paragraph looks long.

## 5. إن قلت / قلت

Objection and answer are the load-bearing structure of this literature. Both survive, in
that order, with the relation between them unbroken, in the classical frames: «إن قلت…
قلت…»، «فإن قيل… قلنا…»، «لا يقال… فإنّه يقال…»، «ويرد عليه… والجواب…». Never collapse an
objection and its answer into a single assertion. If the speaker raised an objection and
did not answer it, it stays unanswered: supplying the answer is the most tempting
invention in this material.

## 6. Bold is structure, not emphasis

`**bold**` marks the lead-ins of §3 and nothing else. A printed تقرير carries its terms in
plain type: no technical term, scholar, narrator, book, enumerated item, or conclusion is
bolded in running text — not on first mention, not in an isnad, not to stress a point.
Never bold a heading's text; it is already bold in the converted document.

## 7. `---` dividers

A divider separates sections that are independent of each other: a self-contained ethical
talk or narration from the lesson around it, or — rarely — two unrelated مسائل. Most
lessons need none. Never use one between a proof and its objection, between sibling
topics, or as decoration before the conclusion.

════════════════════════════════════════════════════════════

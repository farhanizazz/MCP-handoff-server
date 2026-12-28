# Career & Project Experience Notes (Quantified CV Bank)

This handoff project stores verified, result-based metrics, CV bullet drafts, and supporting UX/engineering evidence across Farhan Izzuddin Az Zufar's projects for tailoring CVs, portfolios, and interview answers.

---

## 1. RAT-SET-GO

- **Context**: Apple Developer Academy @ Infinite Learning · Batam
- **Timeline**: Sep 2026 – Dec 2026
- **Role**: iOS Developer & UX Researcher
- **Stack**: SwiftUI, SpriteKit, Vision, GitHub, Notion (task tickets), AI-Assisted Coding Tools

### Verified Quantified CV Bullets
- "Built 4 core gameplay screens in 2 weeks from Notion tickets using AI-assisted coding tools; reviewed 10+ PRs/commits to keep deployments stable."
- "Validated gameplay with 5 testers/children, surfacing 5 UX blind spots resolved before TestFlight/App Store release."

### The 5 UX Blind Spots Surfaced & Resolved

#### 1. Unclear Shuffle Movement Cues (Jumping / Single-Foot Kicking Instead of Full-Body Shuffle)
- **User's Core Note**: The instructions in the app were not clear enough. The team expected children to "shuffle" around laterally to hit the rats, but because of the visual cues provided, children jumped around instead of shuffling. After diagnosing why, the team reworked the illustration so users understood the intended movement more clearly.
- **Usability Board Field Notes (SHUFFLE)**:
  - Children did not know how far back to step (`"mereka tidak paham harus sejauh apa mundurnya"`), and real testing spaces often had limited room and obstacles despite needing an obstacle-free play area.
  - Because the static tutorial showed a foot positioned above a rat, children thought they had to kick forward (`"tendang kedepan"`).
  - Children moved only one foot to stomp the rat and immediately returned to the center, instead of shuffling their entire body left and right across the lanes.
- **Resolution**: Reworked the movement illustration and visual cues (moving from ambiguous static imagery toward clearer movement cues/animation) so children understood the intended shuffle motion immediately.

#### 2. Directional Punch Mechanics & Tutorial Sequencing
- **User's Core Note**: In the Punch game, children did not immediately understand that rats had to be hit from the direction they were coming from, so the team built an interactive tutorial to teach directional hitting directly.
- **Usability Board Field Notes (PUNCH)**:
  - Children impulsively punched straight ahead (`jab`) during the tutorial; the first tutorial prompt asked for a right hook, and it took roughly 5 seconds for children to notice they had to hit from the right.
  - Tutorial sequence felt backwards: started with right hook, left hook, uppercut, then jab (should introduce `jab` first before hooks and uppercuts).
  - Children were confused about *how* hard or wide to punch at first (`"anak bingung harus nonjok segimana?"`), though once they successfully landed their first hit, they understood the pose and stopped second-guessing.
- **Resolution**: Built an interactive tutorial to explain directional punches step-by-step, aligning progression from simpler, more intuitive hits (`jab`) before hooks and uppercuts.

#### 3. Onboarding Copy, Challenge Labels & Visual Hierarchy for Children
- **Usability Board Field Notes (`Pilih Tantanganmu` & Setup Screen)**:
  - Children were somewhat confused by the abstract challenge titles `Rebut Keju` and `Lindungi Keju` without immediate visual cues indicating hand-punching vs. foot/leg movement.
  - On the setup screen (`"Taruh perangkatmu lalu mundur"`), children did not understand the word `"perangkat"` (device).
  - Instruction text lacked prominence and contrast against the background (recommended centering with a contrasting background/color).
  - The `"Lanjut"` button was too small, and the static setup illustration was hard for children to understand (flagged to replace with animation).
- **Resolution**: Simplified child-friendly phrasing, centered high-contrast instructions, enlarged primary navigation controls (`Lanjut`), and prioritized replacing static setup graphics with animation plus clearer hand/foot icons on challenge cards.

#### 4. Camera Framing, Dual-Overlay Clutter & Distance Readability (`MASUK KE AREA`)
- **Usability Board Field Notes (Camera Setup & In-Game HUD)**:
  - The framing overlay did not visually depict that hands must stay visible inside the camera frame.
  - Children were unsure whether to stand or sit and did not know the correct starting stance.
  - Overlapping text appeared simultaneously (`"MASUK KE AREA"` + `"Aku tidak bisa melihat kepalamu"`), competing for attention.
  - Top-edge instruction banners were too small and verbose to read from standing distance; children skipped reading the top instructions and jumped straight into action.
- **Resolution**: Removed the redundant `"MASUK KE AREA"` banner, enlarged the critical framing prompt (`"Aku tidak bisa melihat kepalamu"`), and clarified standing/hand-in-frame positioning cues for readability from a distance.

#### 5. Low-Light Vision Tracking Instability & Depth Perception
- **Usability Board Field Notes (Environment & Tracking)**:
  - Most real-world child test sessions happened in dim lighting (`remang-remang`), and the team had not yet determined the minimum ambient lighting threshold.
  - Dim lighting caused Vision glove-tracking to flicker (`kedap-kedip`), making punches miss unpredictably.
  - When hits failed to register, children tried swinging slowly and fast, and spontaneously stepped closer to the screen trying to reach the rats.
- **Resolution / Mitigations (Design & Technical Notes from Sticky Notes)**:
  - *Design*: Communicate that the app works better in a well-lit environment, and note that it works well extended to a larger screen.
  - *Technical follow-ups tracked*: Ambient light detection check inside the game, camera low-light mode investigation, and in-game screen ring-light option.

### Positive Usability Signal
- Once tracking worked reliably and children landed hits on the rats, they laughed, snapped into proper stance, and gave enthusiastic positive feedback (`"seru kalo gak ngebug, apalagi pas tikusnya kena"`, `"banyak respon positif katanya seru setelah mencoba"`).

---

## 2. Dolan

- **Context**: Apple Developer Academy @ Infinite Learning · Batam
- **Timeline**: Jul 2026 – Aug 2026
- **Role**: Product Designer
- **Tools**: Figma, Sketch, Miro, User Interviews, Usability Testing

### Verified Quantified CV Bullet
- "Validated 4 core flows with 8+ testers, identifying and resolving 13 usability friction points before handoff."

### Synthesized Usability Findings & Action Plans (Miro Board: 4 Flows, 13 Friction Points)

*Note: Synthesized from usability testing board across 4 core scenarios plus documented session notes from Alisa, Rizal, and Aries.*

#### Flow 1: Create Activity (`User bisa buat aktivitas`) · 4 Friction Points
1. **Form overwhelm**: Users completed the flow but felt surprised by the amount of fields on the Create Activity form without guidance.
   - *Action Plan*: Add onboarding for the Create Activity page.
2. **Scroll discoverability**: Users did not realize the Create Activity form was scrollable.
   - *Action Plan*: Add a bottom blur/fade indicator and a slim scrollbar on the side.
3. **Missing finish time**: Users were confused when scheduling activities because there was no finish time field.
   - *Action Plan*: Add a finish time input on the Create Activity page.
4. **Card vs. form visual inconsistency**: Activity cards displayed a wallet/budget icon on tags, but the Create Activity form did not show the same icon.
   - *Action Plan*: Display matching icons from Activity Card tags inside the Create Activity form.

#### Flow 2: Join Activity (`User bisa join aktivitas`) · 4 Friction Points
1. **Unclear Home section separation**: Users struggled to distinguish between `Today's Activities` and `Discover New Activity` on the Home screen.
   - *Action Plan*: Rename `Today's Activities` to `Your Today's Activities` to clearly mark activities the user has already joined before they start.
2. **Abrupt post-join navigation**: Users felt the flow jumped too suddenly when joining an activity redirected them straight into the room chat.
   - *Action Plan*: Add host-configurable join methods on Create Activity:
     - `Auto Join`: Participants join immediately without host approval.
     - `Approval Required`: `Request to Join` button changes to `Waiting` after submission; host receives a join-request notification; upon approval, participant receives confirmation notification and unlocks the activity room chat.
3. **Missing role indicator on cards**: On `Today's Activities` and `Registered Activities`, users had to tap into each card just to see if they were a Participant or Host.
   - *Action Plan*: Add a `Participant` or `Host` label directly on cards in `Today's Activities` and `Registered Activities`.
4. **No search in Registered Activities**: Users felt confused because they could not search their list of registered activities.
   - *Action Plan*: Add a search bar component on the `Registered Activity` list page.

#### Flow 3: Discover & Invite New People (`User bisa mencari orang baru dan mengajak orang baru beraktivitas`) · 3 Friction Points
1. **Indirect invitation flow**: Users struggled to invite someone directly into an activity because they were forced to go through chat manually.
   - *Action Plan*: Add direct invite participant controls on the Create Activity form, on each user's profile page, and inside chat.
2. **Overly formal profile fields**: Displaying gender and age publicly made user profiles feel too formal/corporate.
   - *Action Plan*: Keep gender and age system-internal (hidden from public profiles) and use them solely as optional host-side eligibility filters when creating an activity (restricting visibility to matching gender/age ranges).
3. **No friends list**: Users could not see the list of people they had already added/befriended in the app.
   - *Action Plan*: Add a `Friends` section to the user profile.

#### Flow 4: Review Users (`User bisa review orang`) · 2 Friction Points
1. **Inconsistent Submit button layout**: The long `Submit` button placement on the Review page was inconsistent with other buttons in the app.
   - *Action Plan*: Standardize the Submit button layout anchored at the bottom of the Review page.
2. **Ambiguous review context**: Users were unsure whether reviews applied to the person generally or to their behavior during a specific activity.
   - *Action Plan*: Allow users to review participants directly from the Activity page.

### Additional Raw Notes Tracked (`Misc` & Tester Log)
- Documented tester feedback in the Miro board included **Alisa**, **Rizal**, and **Aries** (covering extra backlog ideas such as notification inbox for join requests, public/private/friends-only activity visibility, map-first discovery view, reminders/alarms for upcoming hosted/joined activities, simplified hobby tag icons, segmented controls for 2–3 option selectors, and optional activity-linked reviews).

---

## 3. KawanSehat

- **Context**: Apple Developer Academy @ Infinite Learning · Batam
- **Timeline**: Mar 2026
- **Role**: Lead Designer & Developer
- **Scope**: 14 screens delivered in a 2-week sprint

### Verified Quantified CV Bullet
- "Delivered 14 screens in a 2-week sprint, resolving 2 functional/flow bugs during QA and refactoring duplicate AI-generated code."

### QA & Technical Debt Findings
1. **Functional/Flow Bug — Onboarding screen order**: Incorrect screen sequence compared to design specs.
2. **Functional Bug — Incomplete Profile Edit**: Profile Edit functionality was not implemented completely against requirements.
3. **Code Quality / Refactor (not a UI/functional bug)**: Teammate's AI-generated code introduced duplicate functions requiring manual cleanup and refactoring.

---

## 4. Genjreng

- **Context**: Apple Developer Academy @ Infinite Learning · Batam
- **Timeline**: May 2026 – Jul 2026
- **Role**: Lead Designer & Developer
- **Tools**: Sketch, SwiftUI, watchOS, Miro Kanban (task management)

### Verified Quantified CV Bullet
- "Coordinated priorities, ownership, and a ~33-item backlog in Miro Kanban across a 5-member cross-functional team to deliver on schedule."

---

## Next Projects Queue
- [x] RAT-SET-GO (Sep – Dec 2026)
- [x] Dolan (Jul – Aug 2026)
- [x] Genjreng (May – Jul 2026) *(tool recorded; add sprint/playtest numbers if available)*
- [x] KawanSehat (Mar 2026)
- [ ] PT. Venturo Pro Indonesia (Jan – Jul 2025)
- [ ] PT. Mitra Informatika (Jan – Jun 2024)
- [ ] StyleStash (2024)
- [ ] KelolaKos (Independent)
- [ ] SCALE Exchange Program Facilitator

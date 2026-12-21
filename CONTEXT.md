# Bountywell domain terms

The words below mean one thing each in code, issues and reviews. Where the UI and the stored data use different names, both are listed.

**Person** - someone whose servings are tracked. The UI says "person"; storage, `app.js` and the sync payload say "profile" (`dailyDozenProfiles`, `currentProfile`). Each Person has their own Plan and Day log.

**Household** - every Person on this install, synced and exported as one record. Each Person in the Household has a name, a color, an emoji, a legacy diet-type seed, a Plan or none, and a Day log. The selected Person is not part of the Household; it is which Person this device is showing. A celebration is not part of the Household; it is this device remembering that it already marked a Complete day.

**Category** - one row on the tracker screen, such as Beans or Exercise. The catalog in `js/categories.js` defines its ID, name, icon, and other metadata. The Person's current Plan supplies its Serving count.

**Serving** - one checkbox in a Category. Servings are counted, not individually identified: a Category with 2 of 3 Servings done shows its first two boxes checked.

**Plan** - how many Servings each Category asks for, for one Person. A saved map in `dailyDozenCustomServings_<profileId>` takes precedence, including an empty or partial map. With a missing or null map, the legacy diet-type seed (`dailyDozenDietType_<profileId>`) supplies the named preset, falling back to the standard preset. Resolving the effective Plan leaves storage untouched. Existing locally stored counts are read as saved. Customize clamps an edited count to 0 through 9, and Household intake accepts a present map only when every count is an integer in that range.

**Day log** - a Person's record of Servings done, per Category, per day. `js/day-log.js` owns its rules; `storage.loadData`/`saveData` only persist it. Stored as `{ [Day key]: { [categoryId]: number[] } }`, where each array holds the checked Serving indices. Writes store the prefix `[0 .. done-1]` and drop empty Categories and empty days. Reads count the distinct indices below the Category's current Serving count, so indices left over from a larger Plan are ignored.

**Local day** - a civil date that exists in the device's time zone, even if its first local time comes after midnight. The tracker, History and Streak use the same local-day rules in `js/local-day.js`.

**Tracker day** - the selected Person's open Local day, displayed and edited with the Plan resolved for that opening and the Person's Day log.

**Day key** - `Date.toDateString()` of a Local day, for example `"Sun Oct 04 2026"`. Only `dayKey()` in `js/day-log.js` builds one. A Local day can have a Day key even when its Day log has no recorded Servings for that key.

**Complete day** - a day with a nonempty Plan where Servings done is at least the total Servings (`total > 0 && done >= total`). Past days are judged against the current Plan, because historic Plans are not stored.

**Streak** - the number of consecutive Complete days ending on the previous Local day, plus today if today is already complete. An incomplete today leaves that run intact. A skipped civil date is outside the run. An existing Local day without recorded Servings is incomplete and ends the backward count before today.

**History** - the selected Person's monthly view of their Day log. It shows progress and monthly totals against their current Plan, shows the Streak as of today, and lets them open any day through today for editing in the tracker.

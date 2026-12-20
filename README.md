# Trace Pro AI for Decaid

> [!IMPORTANT]
> **Standalone development has ended.** AI dial-in is part of Trace Pro starting with v0.104.0. Use the main repository for new releases, updates and issue reports. This archive retains the original releases and the data export tool.
>
> **[Go to Trace Pro](https://github.com/icekale/decaid-trace-pro)** · [Latest release](https://github.com/icekale/decaid-trace-pro/releases/latest) · [简体中文说明](README.zh-CN.md)

## Move to unified Trace Pro

If you installed regular Trace Pro through GitHub, choose **Skins → gear → Check for updates** in Decaid. For a new installation, choose **Install skin → GitHub Release** and enter `icekale/decaid-trace-pro`. After upgrading, enable the home shortcut under **Settings → AI dial-in assistant**.

If you saved dial-in data in the standalone skin, follow these steps.

1. Disable **History → Auto-cleanup** in Trace Pro AI. Check that you have `v0.1.0-alpha.2` or [update to the final migration release](#install-and-try-it).
2. In Trace Pro AI, choose **Settings → Display → Export dial-in data**. Save the JSON file or copy its contents. It includes drinkers, grinder profiles, next-shot plans and local shot notes.
3. In Trace Pro, open **Settings → AI dial-in assistant → Backup and import**. Select the file or paste the JSON and choose **Preview import**. Check the counts and conflicts, then choose **Confirm import**. Existing values in Trace Pro take priority.
4. Check your grinders, plans and notes before removing the standalone skin. To resume automatic cleanup, review the retention period and enable it in Trace Pro.

## Standalone user guide

Trace Pro AI puts your grinder settings and tasting notes beside your espresso curves. Before you grind, check what worked on a favorite shot and decide whether to change the setting. Preparation and review run locally. Online questions are optional. You operate the grinder and machine.

![Trace Pro AI Prepare shows the grinder and next shot plan beside a favorite shot with timing, taste, pressure, inlet and cup flow.](media/en-ai-prepare.png)

## Brewing with Trace Pro AI

These screenshots come from the **Trace Pro AI v0.1.0-alpha offline demo**. They show simulated shots and a sample batch. The Daybreak · Lever profile uses the general review. The readings below describe the example shots.

### Before brewing, find the last setting

When the machine is idle, tap the green **AI dial-in** button near the top of the default **Pro** layout. The button can show the planned setting. Open it to see **Prepare**, **Shot review**, **Personal log**, **Grinder** and **Analysis center**.

![The Pro dashboard shows AI dial-in with a grind setting of 4.2 above the planned preinfusion, hold and decline.](media/en-ai-home.png)

1. In **Personal log**, choose a drinker and set a taste goal. **One a day** prefers an earlier favorite. **Back-to-back shots** prioritizes the previous comparable shot. Guest feedback stays with each shot. Create individual profiles for regular visitors. Use a consistent bag label for beans without a batch ID.
2. Under **Grinder**, save each grinder’s burrs, zero point, finer direction and step size. If 4.2 to 4.1 is one step finer, select **Lower number** and set the step to 0.1. Hand grinders hide RPM and fixed-speed grinders use the saved RPM. Update the profile after changing burrs or recalibrating. Earlier shots retain their settings.
3. In **Prepare**, check the setting and RPM, then tap **Save next shot plan**. Plans are specific to the drinker, batch or bag, recipe steps and grinder. The example shot at 4.2 and 900 rpm was marked **Loved it, repeat** and **Just right**, so the assistant suggests repeating it.

### During the shot, watch pressure and both flow traces

When brewing starts, Trace Pro AI captures the plan, hides the dial-in button and interrupts history reads in the panel. On the Pro chart, **solid lines show measurements and dashed lines show recipe targets**. Check which variable the current stage controls, then see how the other responds.

![Trace Pro AI at 17.8 seconds in the pressure hold. Pressure is 8.90 bar against a 9 bar target. Stop shot stays visible.](media/en-ai-brew.png)

During this hold, pressure reads **8.90 bar** against a **9 bar** target. Blue shows machine inlet flow at **1.72 mL/s**. Orange shows scale-derived cup flow at **1.65 g/s**. If a shot finishes early, use the timing strip to check whether the first drop arrived sooner or the time after it was shorter.

### After brewing, compare with a favorite

Once Decaid saves the shot, open **AI dial-in → Shot review**. Confirm the actual grind setting, RPM, roast level, taste and flow. If a plan was captured at the start, tap **I used** to fill in those settings. Check them before tapping **Save local notes**. You can add details to older shots and exclude interruptions, scale issues and test shots.

![Shot review shows grinder settings and feedback beside the comparison with a favorite shot, including timing and measurements from matching stages.](media/en-ai-review.png)

Here **solid lines show this shot and dashed lines show the reference**. This shot took **25.86 seconds**, **0.14 seconds** less than the favorite. Average cup flow matched over the compared part of the hold. Both shots were marked for repetition, so the assistant suggests keeping the same setting and RPM. Grind adjustments take account of the beans, equipment, recipe, actual settings, stage measurements and feedback.

Open **Analysis center** to filter by profile, roast or batch. The dial-in panel starts with up to 100 summaries and loads up to 12 complete records on demand. Use **History → Manage → Analyze selection** for shots across pages.

![Analysis center shows a bar for each shot split into time to first drop and flow time, with grinder settings and feedback.](media/en-ai-analysis.png)

## Install and try it

Use these instructions to recover standalone data. The `preview` branch retains the final migration release, `v0.1.0-alpha.2`.

### 1. Return to the Decaid dashboard

Open the **Decaid app**. From the espresso screen on Android, swipe inward from either side or tap the system Back button. On iPhone or iPad, swipe right from the left edge. If you see the device scan during first setup, choose **Skip device setup** to pair later.

Scroll down to the grid and tap the palette icon labeled **Skins** to open **Web Interface**. Its position depends on screen width and whether the dashboard shows Notifications.

<img src="media/install-dashboard.png" width="625" alt="Decaid dashboard with the Skins palette icon at the left of the second row in this layout">

### 2. Install the migration release through GitHub Branch

In **Web Interface**, tap the gear in the top right and choose **Install skin → GitHub Branch**. Decaid’s **GitHub Release** dialog looks up stable releases by default. For the preview, enter these values.

| Field | Value |
| --- | --- |
| Repository | `icekale/decaid-trace-pro-ai` |
| Branch | `preview` |

<img src="media/install-menu.png" width="625" alt="The Decaid gear menu shows GitHub Branch under Install skin and the Check for updates command.">

Change the default branch field from `main` to `preview` and tap **Install**. After **Skin installed from GitHub** appears, choose **Trace Pro AI · 调豆助手** under **Active Skin** and tap **Go to skin**. On Linux the button reads **Open in Browser**.

The independent skin ID `trace-pro-ai` allows Trace Pro AI and Trace Pro to be installed together. They share Decaid recipes, shot history, inventory and the per-shot deduction ledger. Each skin saves its own preferences and favorites.

### Update an existing standalone installation

- **GitHub Branch**　Use **Skins → gear → Check for updates** and verify that Trace Pro AI shows `v0.1.0-alpha.2`.
- **ZIP file**　Download the migration ZIP, keep it compressed and choose **Install skin → ZIP file** on the original device. [Download Decaid-Trace-Pro-AI.zip](https://github.com/icekale/decaid-trace-pro-ai/releases/download/v0.1.0-alpha.2/Decaid-Trace-Pro-AI.zip)

### First use

**Language**　Choose **Settings → Display → Language**. In Chinese, open **設定 → 介面與讀數 → 語言** or **设置 → 界面与读数 → 语言**. In Spanish, Japanese or Korean, follow the menu labels below.

- **Español** · Ajustes → Pantalla → Idioma
- **日本語** · 設定 → 表示 → 言語
- **한국어** · 설정 → 화면 → 언어

**System default**　Traditional Chinese and Cantonese locales use Traditional Chinese. An explicit Simplified Chinese script takes priority. Other Chinese locales use Simplified Chinese. Trace Pro AI recognizes regional variants of Spanish, Japanese and Korean. Other languages use English. Your manual choice is saved on this device.

**Offline demo**　Disconnect the machine in Decaid and select **Settings → About → Enter demo**. Add a sample grinder under **AI dial-in → Grinder**, save a plan, pull a simulated shot and open **Shot review**. Exiting clears the sample data and keeps your display preferences.

For a connected machine, pair it and the primary scale in Decaid. While idle, check **Settings → Brew & scale → Gateway mode → Tracking → Save to Decaid**. This setting applies to every installed skin. [Machine controls and stopping](#machine-controls-and-stopping)

## From a profile to the next shot

| Choose a profile | Edit a stage |
| --- | --- |
| Tap **Profiles** or the profile name. Search by original name, translated name or author, then select **Load draft**. | Tap a stage. Drag its purple node vertically for pressure or flow, horizontally for duration. Use the stepper buttons for fine adjustments. |

When editing a stage on a phone or tablet, tap **Expand** to hide the readings and give the chart more room. Tap it again to restore the readings. Stop and warnings stay visible during a shot. Hold a purple handle to see the stage, target and duration. As you drag, the numbers in parentheses show how much each value has changed since you started dragging. Where handles overlap, the closest center wins. You can also select the exact stage from its card.

**Set the whole recipe** by tapping the dose, yield and temperature at the top. Check the stage limits, then choose **Apply → Apply recipe** to update the Decaid workflow. **Brew → Start** is a separate confirmation. To keep a variation, use **Profiles → Save a copy**.

**Revert one parameter.** Tap **Revert** at the bottom of the editor. If you changed preinfusion from 5 to 8 seconds and target yield from 36 to 40 g, tap **Revert** beside **Preinfusion → Max time · 8 s → 5 s**. The target yield stays at 40 g. For profiles with the same name and stage count, the apply dialog compares the draft with the current workflow. Reverting an individual edit still restores the value from the loaded profile. To discard the whole draft, tap **Revert all** and confirm.

**Keep five profiles within reach.** Tap an empty pin to assign a profile. Hold a pin to replace or clear it, or drag it to reorder. On a small screen, select an assigned pin in **Settings → Chart → Pinned profiles** and tap **Move left** or **Move right**. You can search all 94 stock profiles from Decaid 0.9.5 in any of the six languages. For example, search for *palanca tradicional* or *전통 레버* to find *Traditional lever machine*. Custom names, beans and notes keep their original spelling. The library opens on Espresso. Swipe the category bar for pour-over, tea and service profiles. Those use their dedicated Decaid tools or machine controls.

Open **···** beside a profile to review its versions or copy it to a draft. Change a stage and save a copy to keep the previous version. Decaid reuses profiles with identical execution parameters. Rename or archive custom profiles here and use **Archived** to bring them back. Usage counts and the latest rating come from shot history.

## AI barista and local review

Open **Shot recap** or choose a shot in **History → AI barista**. Check total time, estimated first drop, flow time and the stop reason. Tap a time window to inspect the measured traces. Toggle **Review saved shots automatically** under Display in Settings.

Classic Italian espresso focuses on the 9 bar hold. For **Gentle and sweet** and **Best overall pressure profile** (8.4 → 6 bar), compare the hold, time spent in the decline and pressure at the end of the shot. Adaptive v3 shows the last inlet reading before flow control and the initial flow target. The scale measures cup flow separately. Temperature follows the stage sensor. The review matches recipe steps, keeps the saved profile title and labels inferred legacy stages. Other recipes get general guidance.

Use **Add notes** to type or dictate with your keyboard. **Extract details** can prefill readings from Chinese dictation. Check the dial, RPM, roast (five levels from light to dark) and which direction grinds finer, then **Save local notes**. Use a shared bag label for shots without batch IDs. Exclude interrupted or test shots with a reason.

Local notes live in this browser’s Trace Pro AI site data. Deleting a shot in Trace Pro AI removes its local note. Deleting the shot elsewhere can leave the note on this device. Clearing site data removes both notes and local settings. Demo notes and notes saved while storage is unavailable last for the session. Save and export Decaid ratings and notes separately.

**History → Analysis center** reviews the current page. Use **Manage → Analyze selection** for shots across pages. Filter by profile, roast (including custom batch labels) or batch, select A and B and compare **Pressure, inlet and cup flow**. Align the main stage when both shots have a matching stage type. **Compare with a favorite from this batch** pairs the latest eligible shot (B) with the most recent earlier shot (A) you marked for repetition in local notes. Both shots must be in the filtered set and share a batch and recipe. Returning to the analysis center reuses the summaries and filters. Each comparison checks both records again.

In **AI dial-in → Shot review → Ask the assistant**, try “How did pressure and cup flow during the hold compare with my last favorite?” When a reference is available, choose **Both shot summaries** and tap **Preview request** to see what will be sent.

![Ask the assistant in Shot review with a question, both shot summaries selected, service, protocol, model and Preview request.](media/en-ai-review-chat.png)

**Ask the assistant** offers a local reading and optional API calls to OpenAI, DeepSeek, Claude or a custom relay. Use a CORS-enabled service and temporary Bearer tokens. Keep long-lived keys on your server. For a relay, enter its HTTPS base URL (e.g. `https://relay.example/v1`), protocol and model. **Test connection** sends a fixed phrase. Questions default to text only. Optionally include a summary of one or two shots with measurements and confirmed feedback. Check **Preview request** before **Confirm and send**. Responses are plain text. Machine controls stay with the operator.

The system keyboard handles dictation. Tests and questions may incur charges. Closing the panel, backgrounding the page, losing the connection, switching machines or starting a shot clears temporary tokens and aborts pending requests.

## Compare two shots

In **Analysis center → Compare shots**, choose **Pressure, inlet and cup flow**. A uses solid lines and B uses dashed lines. These two demo shots used different profiles. At 13 seconds, pressure is 6.09 bar for A and 9.08 bar for B, yet both show 1.65 g/s at the cup. For a grind decision, compare shots with the same recipe, batch and equipment, then check the same stage and your notes.

![Two shots aligned at the start. The cursor at 13 seconds shows pressure, inlet, cup flow, temperature and yield for both.](media/en-ai-combined.png)

Open **History → Filters** to narrow the list by beans, batch, grinder, a profile chosen from your history or rating. Keywords search partial profile names and tasting notes. Select a shot, tap **Compare as A**, then choose B. Align the curves by start or first drop and drag the cursor to read both samples. Gaps and missing values show a dash. Set either shot as a reference to keep it across restarts.

**Shot recap** appears in the toolbar after a complete shot with measured yield has been saved. Review target error, rate the shot, add notes or compare with the previous shot. **Brew again** opens the usual confirmation for the current recipe. **History → Trends** shows 7 or 30 local calendar days. Variation is the population standard deviation of available values. Coffee usage uses the recorded dose or the recipe dose.

Apply any filters first, then open **History → Manage**. Choose shots individually or use **Select page**. The selection follows you across pages. **Export selected** saves a CSV summary or JSON with the original records and samples. Tap **Delete** to review the count, dates, profiles, best shots and reference before confirming. Deletion is permanent and stock deductions stay in effect. Unconfirmed shots stay selected for review and retry.

You can also export a page, a pair or a reporting period as CSV or JSON. Open a single shot for a PNG pressure chart. In a WebView that blocks downloads, select the text or save the image from the preview.

**Both skins share Decaid history. Each skin stores its own protection marks.** Auto-cleanup defaults to off. If you use both skins, enable it in just one and mark the shots you want to keep in that skin, including favorites, best shots and references from the other skin. Cleanup removes records from both histories.

**History → Auto-cleanup** can keep the last 7, 30, 90, 180 or 365 days. Review the preview, tap **Enable auto-cleanup**, then **Allow auto-cleanup** in Trace Pro AI. No system file permission is needed. You can save a rule even if no shots have expired or the machine is asleep or heating. After a connection change, tap **Reload** to review a fresh preview. Select a new period if you switched machines.

Cleanup runs only while Trace Pro AI is in the foreground and the machine is idle. It checks every 24 hours after the first run. A missed check runs when the idle dashboard is next visible. Open the same menu to see the active rule and last result or turn cleanup off.

Cleanup permanently deletes expired espresso records, samples, ratings and notes for the selected machine from Decaid, including shots outside the current filters. Stock deductions stay in effect. It keeps the latest shot, the dashboard replay, best shots, favorites marked for repetition and the reference on this device. It skips records without a valid timestamp or matching machine serial number. Cleanup settings stay in this browser and protection uses local marks. Unconfirmed deletions are retried at the next check.

**Settings → Display → Replay after brewing** is on by default. The measured curve stays on the dashboard until the next extraction begins and returns after rinsing, steaming or dispensing hot water. Tap **Next shot** to preview the recipe and **Last shot** to switch back. On reopening, Trace Pro AI restores the latest Decaid record if it is an espresso shot with usable samples and a matching machine serial number.

Drag across the chart to inspect a sample. Open **History**, select an earlier shot and tap **Overlay reference**. Tap **Reference** on the dashboard to see the numbers or remove the overlay.

Choose **Reuse recipe** in the earlier record to bring its profile, dose, yield and grinder settings into a new draft. If the historical dose or yield is missing, the confirmation lists values carried over from the current workflow. An explicit 0 g still disables weight-based stopping.

<details>
<summary>How to read the chart</summary>

- **Solid lines** map pressure (green, bar), inlet flow (blue, mL/s), cup flow (amber, g/s), yield (violet, g) and mix temperature (pink, °C). Tap inlet flow, cup flow, temperature or yield to toggle its trace. Missing samples leave gaps.
- **Dashed lines** show the active pressure or inlet-flow target. The plan ahead uses the configured maximum stage times. Exit conditions may shorten a stage.
- **Amber shading** marks pressure error above the threshold in **Settings → Chart**. Each stage card shows its own average absolute error in the active control unit.
- **Flow control** shows **Check** when inlet flow differs from the target by more than 0.5 mL/s. If pressure has reached the stage cap and flow is more than 0.5 mL/s below target, the display shows **Pressure cap** instead.
- **Purple nodes** show the next-shot draft. The recorded shot stays available beneath the edit. **Dotted lines** add reference pressure, inlet flow, cup flow and yield. The temperature axis follows this shot alone.
- **First drop** is estimated from sustained weight gain. **Flow time** starts then. The comparison uses the displayed precision. A disconnected scale or machine can leave an incomplete record.

</details>

**Reading yield.** After swapping cups before flow, allow the scale to settle. A sudden weight change after first drop can make net yield and average cup flow unreliable. Missing estimates appear as “—”. Leave the cup in place for up to four seconds after stopping to capture a stable yield including drips. The dashboard and history prefer a positive saved yield. When the saved value appears to include the cup and final drips, Trace Pro AI estimates net yield from the samples. A history record without settling samples uses the last measured net yield, which can be lower than the settled dashboard value. An implausible increase across a scale outage leaves yield and average cup flow blank. Trace Pro AI retries when Decaid takes longer to save a shot.

## Set up the dashboard

| Pro · Review the trace | Classic · Follow the glass |
| --- | --- |
| ![Pro shows the complete curve by stage and the AI dial-in button with feedback.](media/en-ai-pro.png) | ![Classic shows the glass beside the chart, with AI dial-in in the toolbar.](media/en-ai-classic.png) |
| **Minimal · Track time and yield** | **Daybreak · Record taste** |
| ![Minimal pairs two dials with pressure and cup flow.](media/en-ai-simple.png) | ![The Daybreak summary shows shot time, flow time, ratio and taste choices.](media/en-ai-daybreak.png) |

Tap the current layout name while idle to open the four previews. The check mark shows your selection. The picker closes when brewing starts. Trace Pro AI remembers your layout on this device independently of the light, dark or system theme. New installations and reset settings use **Pro**. Editing opens the full-width Pro chart. The sun or moon beside **Settings** changes the theme in one tap.

- **Daybreak**. Check the current profile, dose, target yield, brew temperature and maximum time against the sunrise. Tap the numbers to edit the recipe. During a shot, follow the stages, chart, yield gauge and brew ratio. **Replay chart** keeps the live timer, yield and **Stop** available. **Edit next shot** opens a draft you can apply once the machine is idle. With automatic replay enabled, a completed shot shows a summary and **Brew again**. Taste feedback appears once the saved record matches this shot. Choose a response, review your notes and save them in the recap.

- **Pro**. On wide screens the default layout groups the active pressure or inlet flow reading with its target and deviation. Hiding or reordering readings takes precedence over this grouping. Tap a reading with an eye icon to toggle its trace without hiding the value. Before brewing, the chart labels pressure and inlet flow targets where space allows. During a shot, the strip above the chart and the stage card highlight the same stage. A reading of **4.9 / 5 s** means that 4.9 seconds separate the first and latest samples in a stage with a 5-second limit. In replay the stage times follow the cursor. The crosshair shows measured pressure or inlet flow for the selected sample. When the channel is hidden or the sample is missing, the cursor shows time alone.
- **Classic**. Before brewing, check the recipe’s maximum time and target yield by the glass and the scale weight in the footer. During a shot, the large digits show elapsed time and net yield. Set a dose to see the brew ratio. The brass arc and percentage track progress toward the dashed line. A check appears at the goal. Turning off stop by weight hides the target markings. The stream and ripples in the crema follow cup flow and stay still with reduced motion enabled. Tap the glass to enlarge it and tap again to shrink it. Tablets keep the chart in view. On phones the glass fills the chart area. Custom colors in **Chart** take precedence over the Classic palette.
- **Replay**. Drag the chart or tap the first drop, brew, peak or decline time. In Pro on wide screens, these markers sit beside the timer during extraction. In Classic on landscape tablets, look in the toolbar when using a reference shot or the demo. If extraction is still in progress, the **Live** timer and yield keep updating while the chart cursor marks the selected time. Classic shows the cup level and readings at the selected moment. Minimal and the Daybreak summary temporarily open the Pro chart. Tap the selected time again or choose **Exit replay** to return. Switching to Minimal or Daybreak also exits replay.
- **Minimal**. At rest, check the scale weight, maximum profile time and target yield. During a shot the timer marks the estimated first drop and flow time, extending its range in one-minute increments. The yield dial shows progress, grams left or over, and a check mark at the goal. After the shot it shows the brew ratio when the recipe includes a dose. With reduced motion enabled, the arcs update directly with each sample. Tall phones pair time with pressure above yield and cup flow. Scroll down for shortcuts on very short landscape screens.

- **Beans** tracks roast batches, roast date, grinder and setting. Select **Use batch** to prepare the next shot. Check remaining doses, reuse a grind setting and see the top-rated shot. The low-stock threshold defaults to 54 g. Use **Adjust stock** for corrections.
- **Stock deduction** in Trace Pro AI is off by default. When DYE2 manages inventory, Trace Pro AI leaves deductions to DYE2. Otherwise confirm a deduction in the shot details or enable **Settings → Display → Deduct after a shot** on one device. Trace Pro AI uses the saved shot ID and the observed pouring stage, even without a scale. Keep the skin open through saving. Interrupted sessions or missing records can require a manual stock check. If a write is uncertain, check the batch balance. Decaid offers no atomic cross-device stock update.
- **History** stores ratings and tasting notes. Mark a favorite shot for a bean to find it again from the bean details.
- **Shot sound** is on by default. In **Settings → Display → Shot sound**, choose Classic ding, Soft bell, Wood tap, Double chime or Rising trio and tap **Preview sound**. Muting keeps your choice. Trace Pro AI tries to enable audio on opening or resuming, including for shots started at the group head. If the browser requires a gesture, tap the page or choose **Preview sound**. The selected sound plays once after sustained weight gain, a matching shot completion event and an idle machine. Preheat cancellations, maintenance, disconnects and history playback stay silent. The demo supports the same sounds. Use your device’s media volume.
- **Display** controls language, theme, layout, reading visibility and order, precision, focus during shots and automatic replay. **Chart** controls trace visibility, colors, line weight, pressure error and pins. **Devices** shows connections and offers tank-level calibration after a refill.
- **Water remaining** appears beside the level and in **Settings → Devices** on recognized DE1 models with the stock porcelain tank, including DE1 PRO. Trace Pro AI adds 5 mm to the reported level, rounds down to whole millimeters and looks up the volume in Decent’s CAD table. For example, 48 mm gives ≈1559 mL. Above the table range, the estimate stays at ≈2058 mL and the raw level remains available for calibration. The tank gauge uses estimated volume until you calibrate it, then shows the percentage of full height. Calibration does not change the milliliter estimate. The refill warning uses the raw level. Bengle and unknown models show the level alone. [Tank comparison](https://decentespresso.com/compare) · [Height correction](https://github.com/decentespresso/de1app/blob/2748bbcd98fb5db5ee3055fece9b9ae3c915fce6/de1plus/de1_comms.tcl#L559-L565) · [Volume table](https://github.com/decentespresso/de1app/blob/2748bbcd98fb5db5ee3055fece9b9ae3c915fce6/de1plus/vars.tcl#L4285-L4367)

Decaid stores profiles, beans, batches, grinders and shot records. This device stores display preferences, pins, favorites, recently used profiles and best-shot marks under the skin ID `trace-pro-ai`. Before switching tablets or browsers, choose **Settings → Display → Favorites and bookmarks → Back up to Decaid**. Connect to the same Decaid instance and choose **Restore from Decaid** to recover pins, favorites, recent profiles and best-shot marks. Each backup replaces the previous one. If this device has no pins, favorites or best-shot marks, Trace Pro AI asks again before replacing the backup, even when recent profiles are present. New backups include display preferences, colors, sound, tank calibration and the reference shot. After restoring on another device, check tank calibration and enable automatic deduction only on your chosen device. Use **Export dial-in data** to back up drinkers, grinders, plans and local notes separately.

## Machine controls and stopping

Trace Pro AI uses **Tracking** to apply recipes and start shots. Decaid handles the saved yield target with a compatible primary scale. In **Full** mode, the skin is responsible for stopping and Trace Pro AI requires manual stopping. **Disabled** blocks applying profiles and starting shots. On GHC machines, use the group-head button to start.

**Stop** stays available while a start is pending. If live data stalls, Trace Pro AI first checks that Decaid is connected to the same machine serial number. A Bluetooth disconnect during a shot triggers a warning. Reconnecting the same machine preserves the trace with a gap. Changing machines clears the trace. Steam shutdown allows up to eight seconds for confirmation. **Machine stopped** requires an idle snapshot. If a recipe write is unconfirmed, check the machine and recipe and use **Reload** in the message bar. Watch the machine during extraction. If the connection or scale drops, or a stop is unconfirmed, check the machine and stop it at its controls if needed. For steam, hot water and flushing, save changed settings and reopen the panel to start. On the dashboard, **Tare** acts immediately.

**Sleep and wake**　In **Settings → Devices → Dashboard confirmations**, you can turn off **Confirm before sleep** and **Confirm before waking** independently. Both are on by default. Turning either off makes the corresponding dashboard button send its request with one tap. Changes take effect immediately and do not affect standby taps or automatic wake.

When the machine reports sleep, Trace Pro AI shows the default Streamline.js standby image bundled with Decaid, whether sleep started automatically or manually. The time and date appear at the bottom even if the image is unavailable. On supported devices, the embedded Decaid view caps standby brightness at 10% and restores the previous brightness when the panel returns. In the Decaid app, tap the standby screen once to wake the machine and return to the panel. In a browser, tapping opens the panel. While the machine sleeps, the standby screen returns after 30 seconds of inactivity. A scheduled wake or a wake at the machine restores the panel automatically.

On Android and iOS, Trace Pro AI waits up to 15 seconds for the machine's status and serial number when you unlock the device and return to Decaid or switch back from another app. If the machine was idle or asleep when you left and the same machine is asleep when you return, Trace Pro AI sends one wake request. To wake the machine manually, tap **Wake** at the bottom and confirm if prompted.

To let the tablet lock on its normal timeout while the machine sleeps, open **Settings → Brew & scale** while idle, turn off **Keep display awake** and choose **Save to Decaid**. This setting applies to all skins.

## Compatibility and build

This alpha has been checked with Node.js tests, browser demo sessions and exported shot replays. Physical hardware, tablet WebViews and live model calls still need device testing.

With Node.js 22 and Info-ZIP (`zip` and `unzip`), run the following from the repository root.

```sh
npm ci
npm test
npm run build
```

The reproducible build writes [downloads/Decaid-Trace-Pro-AI.zip](downloads/Decaid-Trace-Pro-AI.zip) with all six languages and local fonts. The ZIP includes the [MIT license for Trace Pro](LICENSE) and the separate [font and icon licenses](src/FONT-LICENSES.txt).

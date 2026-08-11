let voters = [];
let aiOverviewChart = null;

async function loadAI(){
    voters = await fetchVoters();
    calculateAI();
}

loadAI();

function calculateAI(){
    let families = new Set();
    let strong = 0;
    let swing = 0;
    let risk = 0;

    let tbody = document.querySelector("#priorityTable tbody");

    // Build every row as a string first and set innerHTML ONCE at the
    // end. Appending with tbody.innerHTML += "..." inside a loop makes
    // the browser re-parse the whole (growing) table on every voter -
    // with 27k+ voters that's what froze the tab ("Page Unresponsive").
    let rows = [];

    voters.forEach(v => {
        families.add(v["House No"]);

        let priority = "LOW";

        if (v.Leaning === "With Us") {
            strong++;
            priority = "LOW";
        } else if (v.Leaning === "Neutral") {
            swing++;
            priority = "MEDIUM";
        } else {
            risk++;
            priority = "HIGH";
        }

        if (priority !== "LOW") {
            rows.push(`
                <tr>
                    <td>${voterNameLink(v)}</td>
                    <td>${v.Villages}</td>
                    <td>${v["House No"]}</td>
                    <td>${v.Leaning}</td>
                    <td>${priority}</td>
                </tr>
            `);
        }
    });

    tbody.innerHTML = rows.join("");

    setKPIPlain("familyCount", families.size);
    setKPI("strongSupport", strong, voters.length);
    setKPI("swing", swing, voters.length);
    setKPI("risk", risk, voters.length);

    recommend();
    chart(strong, swing, risk);
}

function recommend(){
    let txt = "";
    let neutral = voters.filter(v => v.Leaning == "Neutral").length;
    let without = voters.filter(v => v.Leaning == "Not With Us").length;
    let support = voters.filter(v => v.Leaning == "With Us").length;
    let total = voters.length || 1;

    let supportPct = ((support / total) * 100).toFixed(1);
    let neutralPct = ((neutral / total) * 100).toFixed(1);
    let againstPct = ((without / total) * 100).toFixed(1);

    let isGood = support > without;

    if (isGood) {
        txt = `
            <h2 style="color:green;">Safe Position</h2>
            <p>Focus on Neutral voters. Maintain existing supporters.</p>
            <ul class="ai-verdict-bullets" style="padding-left:20px;">
                <li>Support base is strong at ${supportPct}% - keep regular volunteer contact so it doesn't drift to Neutral.</li>
                <li>${neutralPct}% are still Neutral - target them first, they're the fastest to convert while sentiment is favourable.</li>
                <li>Prioritise turnout planning (booth-level transport, reminder calls) since the numbers favour a win.</li>
                <li>Use verified supporters as local influencers for door-to-door visits in swing houses.</li>
                <li>Keep an eye on the ${againstPct}% Not With Us group so it doesn't grow - log reasons in Remarks.</li>
                <li>Re-check this after every data refresh to confirm the lead is holding, not shrinking.</li>
            </ul>
        `;
    } else {
        txt = `
            <h2 style="color:red;">Risk Position</h2>
            <p>Large number of voters are against. Focus door-to-door campaign.</p>
            <ul class="ai-verdict-bullets" style="padding-left:20px;">
                <li>Opposition sentiment is high at ${againstPct}% - this needs an active response, not routine follow-up.</li>
                <li>Run door-to-door visits in the booths with the most Not With Us and Flagged voters first.</li>
                <li>${neutralPct}% Neutral voters are the real battleground - prioritise them over firm opposition.</li>
                <li>Identify the highest-population houses driving the opposition and resolve their local issues directly.</li>
                <li>Increase Follow-Up frequency and log outcomes in Remarks to track whether the approach is working.</li>
                <li>Re-run this check weekly during the campaign to see whether the Risk percentage is trending down.</li>
            </ul>
        `;
    }

    document.getElementById("recommendation").innerHTML = txt;
}

function chart(a, b, c){
    let canvas = document.getElementById("aiChart");
    if (!canvas) return;
    if (aiOverviewChart) aiOverviewChart.destroy();

    aiOverviewChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: ["Support", "Neutral", "Against"],
            datasets: [{
                label: "Voters",
                data: [a, b, c],
                backgroundColor: ["#28a745", "#ffc107", "#dc3545"]
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } }
        }
    });
}

// ==========================================================
// DRAG & DROP EXCEL/CSV -> /api/ai_predict
// Analyzes whatever file is dropped/chosen and shows a Good
// Position / Risk Position verdict with a percentage split and
// tailored bullets. Does NOT touch the live voter data.
// ==========================================================

function initAIDropZone(){
    const zone = document.getElementById("aiDropZone");
    const input = document.getElementById("aiFileInput");
    if (!zone || !input) return;

    zone.addEventListener("click", () => input.click());

    zone.addEventListener("dragover", (e) => {
        e.preventDefault();
        zone.classList.add("dragover");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
    zone.addEventListener("drop", (e) => {
        e.preventDefault();
        zone.classList.remove("dragover");
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            runAIPredict(e.dataTransfer.files[0]);
        }
    });

    input.addEventListener("change", () => {
        if (input.files && input.files[0]) {
            runAIPredict(input.files[0]);
            input.value = "";
        }
    });
}

async function runAIPredict(file){
    const okExt = /\.(xlsx|xls|csv|pdf)$/i.test(file.name);
    if (!okExt) {
        toast("Unsupported file type - please drop an Excel (.xlsx/.xls), CSV, or PDF file.", "error");
        return;
    }

    toast(`Analyzing ${file.name}...`);

    const formData = new FormData();
    formData.append("file", file);

    try {
        const res = await fetch("/api/ai_predict", { method: "POST", body: formData });
        const data = await res.json();

        if (data.status !== "success") {
            toast(data.message || "Could not analyze this file.", "error");
            return;
        }

        toast(`Analysis complete - ${data.verdict}`, data.verdict === "Safe Position" ? "success" : "error");
        // Every analyzed file (Excel/CSV/PDF) is kept in the AI Prediction
        // history on the server, so re-fetch the full list - the file
        // just analyzed shows up first, alongside every earlier upload.
        await loadPredictionHistory();
    } catch (e) {
        toast("Could not reach the server - is server.py running?", "error");
    }
}

// ==========================================================
// AI PREDICTION HISTORY
//   Every file ever dropped on this page is saved server-side with
//   its verdict, split, and Recommended Points - so nothing is lost
//   on refresh. Each card also has a Remarks box for the Admin's own
//   notes on that specific analysis, saved back to the server the
//   moment "Save Remarks" is clicked.
// ==========================================================

let aiPredictionHistory = [];

async function loadPredictionHistory(){
    const resultBox = document.getElementById("aiPredictResult");
    try {
        const res = await fetch("/api/ai_predictions");
        if (!res.ok) { resultBox.innerHTML = ""; return; }
        aiPredictionHistory = await res.json();
        renderPredictionHistory();
    } catch (e) {
        // Dropzone still works even if the history can't be loaded.
    }
}

function renderPredictionHistory(){
    const resultBox = document.getElementById("aiPredictResult");
    if (!aiPredictionHistory.length) {
        resultBox.innerHTML = `<p style="color:#666;margin-top:14px;">No files analyzed yet - drop one above to get started.</p>`;
        return;
    }
    resultBox.innerHTML = aiPredictionHistory.map(renderPredictionCard).join("");
}

function renderPredictionCard(data){
    const isGood = data.verdict === "Safe Position";
    const totalDisplay = (data.total !== null && data.total !== undefined) ? data.total : "N/A";
    const totalNote = data.source === "pdf" ? "respondents" : "voters";
    const countLabel = data.source === "pdf"
        ? (data.total ? `${data.total} survey respondents` : "extracted from report sentiment")
        : `${data.total} voters analyzed`;

    let extrasHtml = "";
    if (data.source === "pdf") {
        let bits = [];
        if (data.constituency) bits.push(`<span class="ai-pdf-tag"><i class="fa fa-map-pin"></i> ${data.constituency}</span>`);
        if (data.mla_score !== null && data.mla_score !== undefined) {
            bits.push(`<span class="ai-pdf-tag"><i class="fa fa-star"></i> MLA Score: ${data.mla_score}/100${data.mla_grade ? " (Grade " + data.mla_grade + ")" : ""}</span>`);
        }
        if (bits.length) {
            extrasHtml += `<div class="ai-pdf-tags">${bits.join("")}</div>`;
        }
        if (data.key_names && data.key_names.length) {
            extrasHtml += `
                <div class="ai-pdf-names">
                    <b>Names &amp; groups flagged in the report</b>
                    <ul>
                        ${data.key_names.map(n => `<li><b>${n.name}</b> - ${n.label} <span class="ai-pdf-names-tag ${n.category === "Risk / Watch" ? "risk" : "strength"}">${n.category}</span></li>`).join("")}
                    </ul>
                </div>
            `;
        }
    }

    const id = data.id;
    const uploadedNote = data.uploaded_at ? ` &middot; analyzed ${data.uploaded_at}${data.uploaded_by ? " by " + data.uploaded_by : ""}` : "";
    const remarksValue = (data.remarks || "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    return `
        <div class="ai-verdict-card ${isGood ? "good" : "risk"}">
            <button class="ai-verdict-delete" title="Delete this analysis" onclick="deletePrediction('${id}')">
                <i class="fa fa-trash"></i>
            </button>
            <h2>${isGood ? "✅" : "🚨"} ${data.verdict}</h2>
            <div class="ai-verdict-file">${data.filename} &middot; ${countLabel}${data.source === "pdf" ? " &middot; source: PDF report" : ""}${uploadedNote}</div>
            <div class="ai-verdict-split">
                <div><b>${totalDisplay}</b>Total ${totalNote}<span class="ai-verdict-subtle">100%</span></div>
                <div><b>${data.support_pct}%</b>With Us</div>
                <div><b>${data.against_pct}%</b>Not With Us</div>
                <div><b>${data.neutral_pct}%</b>Neutral</div>
            </div>
            ${extrasHtml}
            <div class="ai-recommended-points-title"><i class="fa fa-list-check"></i> Recommended Points</div>
            <ul class="ai-verdict-bullets">
                ${(data.bullets || []).map(b => `<li>${b}</li>`).join("")}
            </ul>
            <div class="ai-remarks-block">
                <label for="remarks_${id}">📝 Your Remarks (based on this prediction)</label>
                <textarea id="remarks_${id}" class="remark-box ai-remarks-box" placeholder="Add your own points/notes based on this analysis...">${remarksValue}</textarea>
                <button class="btn btn-blue" onclick="savePredictionRemarks('${id}')"><i class="fa fa-floppy-disk"></i> Save Remarks</button>
            </div>
        </div>
    `;
}

async function savePredictionRemarks(id){
    const box = document.getElementById("remarks_" + id);
    if (!box) return;
    const text = box.value;

    try {
        const res = await fetch(`/api/ai_predictions/${id}/remarks`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ remarks: text })
        });
        const data = await res.json();
        if (data.status === "success") {
            const entry = aiPredictionHistory.find(e => e.id === id);
            if (entry) entry.remarks = text;
            toast("Remarks saved");
        } else {
            toast(data.message || "Could not save remarks", "error");
        }
    } catch (e) {
        toast("Could not reach the server - is server.py running?", "error");
    }
}

// ==========================================================
// DELETE A PAST ANALYSIS
//   Removes one dropped file's card from the history - both from
//   the page and from the server, so it doesn't come back on the
//   next refresh. The dropzone above is unaffected; only that one
//   file's results are removed.
// ==========================================================

async function deletePrediction(id){
    if (!confirm("Delete this analysis? This can't be undone.")) return;

    try {
        const res = await fetch(`/api/ai_predictions/${id}`, { method: "DELETE" });
        const data = await res.json();
        if (data.status === "success") {
            aiPredictionHistory = aiPredictionHistory.filter(e => e.id !== id);
            renderPredictionHistory();
            toast("Analysis deleted");
        } else {
            toast(data.message || "Could not delete this analysis", "error");
        }
    } catch (e) {
        toast("Could not reach the server - is server.py running?", "error");
    }
}

initAIDropZone();
loadPredictionHistory();

// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so this page's KPIs/table stay in sync too.
let govisRefreshHook = calculateAI;

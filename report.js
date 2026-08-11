// ======================================================
// GOVIS - REPORT.JS
// Read-only view of the strategic intelligence report,
// loaded from /api/strategic_report.
// ======================================================

async function loadReport() {
    const res = await fetch("/api/strategic_report");
    const data = await res.json();

    document.getElementById("reportTitle").textContent = "🗳 " + (data.title || "Strategic Report");
    document.getElementById("reportSubtitle").textContent = data.subtitle || "";
    document.getElementById("reportClassification").textContent = data.classification || "";

    const tagsBox = document.getElementById("reportTags");
    tagsBox.innerHTML = (data.tags || []).map(t => `<span class="tag-pill">${t}</span>`).join("");

    if (data.mla) {
        document.getElementById("mlaScore").textContent = data.mla.overall_score ?? "-";
        document.getElementById("mlaGrade").textContent = data.mla.grade ?? "-";
        document.getElementById("mlaName").textContent = data.mla.name || "MLA";
        document.getElementById("mlaVerdict").textContent = data.mla.verdict || "";
    }

    const scoreBody = document.querySelector("#scorecardTable tbody");
    (data.scorecard || []).forEach(s => {
        const tr = document.createElement("tr");
        const color = s.status === "STRONG" ? "#c6efce" : "#ffeb9c";
        tr.innerHTML = `<td>${s.indicator}</td><td>${s.score}</td>
                         <td style="background:${color};font-weight:bold;">${s.status}</td>`;
        scoreBody.appendChild(tr);
    });

    const approvalBody = document.querySelector("#approvalTable tbody");
    (data.survey_approval || []).forEach(a => {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${a.category}</td><td>${a.percentage}</td><td>${a.description}</td>`;
        approvalBody.appendChild(tr);
    });

    const issuesBody = document.querySelector("#issuesTable tbody");
    (data.top_issues || []).forEach(i => {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td>${i.num}</td><td><b>${i.issue}</b></td>
                         <td>${i.ground_reality}</td><td>${i.solution}</td>`;
        issuesBody.appendChild(tr);
    });

    const threatList = document.getElementById("threatList");
    (data.threat_radar || []).forEach(t => {
        const div = document.createElement("div");
        div.className = "threat-block";
        div.innerHTML = `<b>${t.name}</b><span class="level-tag">${t.level}</span><p>${t.details}</p>`;
        threatList.appendChild(div);
    });

    const enablerList = document.getElementById("enablerList");
    (data.power_enablers || []).forEach(e => {
        const div = document.createElement("div");
        div.className = "enabler-block";
        div.innerHTML = `<b>${e.asset}</b><span class="level-tag">${e.level}</span><p>${e.details}</p>`;
        enablerList.appendChild(div);
    });

    const boothIntelBody = document.querySelector("#boothIntelTable tbody");
    (data.booth_intelligence || []).forEach(b => {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td><b>${b.zone}</b></td><td>${b.figures}</td><td>${b.action}</td>`;
        boothIntelBody.appendChild(tr);
    });

    if (data.verdict) {
        document.getElementById("verdictSummary").textContent = data.verdict.summary || "";
        document.getElementById("verdictClosing").textContent = data.verdict.closing || "";
        const ol = document.getElementById("verdictPriorities");
        (data.verdict.priorities || []).forEach(p => {
            const li = document.createElement("li");
            li.style.marginBottom = "8px";
            li.textContent = p;
            ol.appendChild(li);
        });
    }
}

loadReport();

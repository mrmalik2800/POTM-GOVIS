// ======================================================
// GOVIS - RESULTS.JS
// Read-only view of the 2022 booth-wise election results,
// loaded from /api/election_results and /api/election_summary.
// ======================================================

let allBooths = [];
let lostBooths = [];

async function loadResults() {
    const [boothsRes, summaryRes] = await Promise.all([
        fetch("/api/election_results"),
        fetch("/api/election_summary")
    ]);

    allBooths = await boothsRes.json();
    const summary = await summaryRes.json();
    lostBooths = summary.lost_booths || [];

    const ks = summary.key_summary || {};
    document.getElementById("kpiTotal").textContent = ks["Total Booths"] ?? "-";
    document.getElementById("kpiWon").textContent = ks["Booths WON by Dr. Pramod Sawant"] ?? "-";
    document.getElementById("kpiLost").textContent = ks["Booths LOST by Dr. Pramod Sawant"] ?? "-";
    document.getElementById("kpiWinPct").textContent = ks["Win %"] ?? "-";
    document.getElementById("votesSawant").textContent = ks["Total Votes - Dr. Pramod Sawant"] ?? "-";
    document.getElementById("votesSaglani").textContent = ks["Total Votes - Dharmesh Saglani (INC)"] ?? "-";
    document.getElementById("overallResult").textContent = ks["Overall Result"] ?? "-";

    renderLostTable();
    renderBoothTable();
}

function renderLostTable() {
    const tbody = document.querySelector("#lostTable tbody");
    tbody.innerHTML = "";
    lostBooths.forEach(b => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${b.Sr_no ?? ""}</td>
            <td>${b.Village ?? ""}</td>
            <td>${b["Parmod Sawant Votes"] ?? ""}</td>
            <td>${b["Opponent (INC)"] ?? ""}</td>
            <td>${b.Margin ?? ""}</td>
            <td>${b["Sensitive Category"] ?? ""}</td>
        `;
        tbody.appendChild(tr);
    });
}

function renderBoothTable() {
    const filter = document.getElementById("filterResult").value;
    const search = document.getElementById("searchVillage").value.trim().toLowerCase();

    let rows = allBooths.filter(b => {
        if (filter !== "ALL" && b.Result_for_Sawant !== filter) return false;
        if (search && !(String(b.Village || "").toLowerCase().includes(search))) return false;
        return true;
    });

    const tbody = document.querySelector("#boothTable tbody");
    tbody.innerHTML = "";
    rows.forEach(b => {
        const tr = document.createElement("tr");
        const resultColor = b.Result_for_Sawant === "WON" ? "green" : "red";
        tr.innerHTML = `
            <td>${b.Sr_no ?? ""}</td>
            <td>${b.Village ?? ""}</td>
            <td>${b["Poling Booth No."] ?? ""}</td>
            <td style="color:${resultColor};font-weight:bold;">${b.Result_for_Sawant ?? ""}</td>
            <td>${b.Margin ?? ""}</td>
            <td>${b.Lost_to ?? ""}</td>
            <td>${b["Sensitive Booth for Dr. Pramod Sawant"] ?? ""}</td>
            <td>${b["Dr. Pramod Sawant (BJP)"] ?? ""}</td>
            <td>${b["Total of valid votes"] ?? ""}</td>
        `;
        tbody.appendChild(tr);
    });
}

document.getElementById("filterResult").addEventListener("change", renderBoothTable);
document.getElementById("searchVillage").addEventListener("input", renderBoothTable);

loadResults();

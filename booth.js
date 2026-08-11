let voters=[];
let boothChart;

async function init(){

voters=await fetchVoters();

loadVillages();

loadCastes();

loadSubCastes();

loadBooths();

dashboard();

}

init();

function dashboard(){

let total=voters.length;

setKPIPlain("totalBooths", new Set(voters.map(v=>v["Booth no."])).size);

setKPIPlain("totalFamilies", new Set(voters.map(v=>v["House No"])).size);

setKPI("flagged", voters.filter(v=>v.Flag=="Yes").length, total);

}

function loadVillages(){

let villages=[
...new Set(voters.map(v=>v.Villages))
].sort();

let select=document.getElementById("villageSelect");

villages.forEach(function(v){

select.innerHTML+=
`<option value="${v}">${v}</option>`;

});

select.onchange=showBooth;

}

function loadCastes(){

let castes=[
...new Set(voters.map(v=>v.Caste).filter(c=>c && String(c).trim()!==""))
].sort();

let select=document.getElementById("casteSelect");

castes.forEach(function(c){

select.innerHTML+=
`<option value="${c}">${c}</option>`;

});

select.onchange=showBooth;

}

function loadSubCastes(){

let subCastes=[
...new Set(voters.map(v=>v["Sub-Caste"]).filter(c=>c && String(c).trim()!==""))
].sort();

let select=document.getElementById("subCasteSelect");

subCastes.forEach(function(c){

select.innerHTML+=
`<option value="${c}">${c}</option>`;

});

select.onchange=showBooth;

}

function loadBooths(){

let booths=[
...new Set(voters.map(v=>v["Booth no."]))
].sort((a, b) => Number(a) - Number(b));

let select=document.getElementById("boothSelect");

booths.forEach(function(b){

select.innerHTML+=
`<option value="${b}">${b}</option>`;

});

select.onchange=showBooth;

}

function showBooth(){

let village=document.getElementById("villageSelect").value;

let booth=document.getElementById("boothSelect").value;

let caste=document.getElementById("casteSelect").value;

let subCaste=document.getElementById("subCasteSelect").value;

let data=voters.filter(function(v){

let ok=true;

if(village!=="") ok=ok && v.Villages===village;

if(booth!=="") ok=ok && String(v["Booth no."])===String(booth);

if(caste!=="") ok=ok && v.Caste===caste;

if(subCaste!=="") ok=ok && v["Sub-Caste"]===subCaste;

return ok;

});

drawChart(data);

showFamilies(data);

}

function drawChart(data){

let withUs=data.filter(v=>v.Leaning=="With Us").length;

let neutral=data.filter(v=>v.Leaning=="Neutral").length;

let without=data.filter(v=>v.Leaning=="Not With Us").length;

if(boothChart){

boothChart.destroy();

}

boothChart=new Chart(

document.getElementById("boothSupportChart"),

{

type:"doughnut",

data:{

labels:[

"With Us",

"Neutral",

"Not With Us"

],

datasets:[{

data:[

withUs,

neutral,

without

],

backgroundColor:[

"#28a745",

"#ffc107",

"#dc3545"

]

}]

},

options:{

responsive:true,

maintainAspectRatio:false

}

}

);

}

function showFamilies(data){

let container=document.getElementById("boothFamilies");

let houses={};

data.forEach(function(v){

let h=String(v["House No"]).trim();

if(!houses[h]){

houses[h]=[];

}

houses[h].push(v);

});

let allHtml=[];

Object.keys(houses).forEach(function(h){

let family=houses[h];

let html=`

<div class="family-card">

<h3>

🏠 House ${h}

</h3>

<p>

Members :

${family.length}

</p>

<table>

<tr>

<th>Name</th>

<th>Age</th>

<th>Gender</th>

<th>Caste</th>

<th>Sub-Caste</th>

<th>Support</th>

<th>Party</th>

<th>Actions</th>

<th>Remarks</th>

<th>Mobile</th>

<th>Flag Date</th>

</tr>

`;

family.forEach(function(p){

let badge="🟡";

if(p.Leaning=="With Us")
badge="🟢";

if(p.Leaning=="Not With Us")
badge="🔴";

let epic = p["EPIC No"];

html+=`

<tr>

<td>${voterNameLink(p)}</td>

<td>${p.Age}</td>

<td>${p.Gender}</td>

<td>${p.Caste || "-"}</td>

<td>${p["Sub-Caste"] || "-"}</td>

<td>${badge} ${p.Leaning}</td>

<td>${partyBlockHtml(p, "boothSetParty")}</td>

<td>
<div class="action-row-sm">
    <button class="btn-sm btn-green" onclick="boothSupport('${epic}','With Us')">With Us</button>
    <button class="btn-sm btn-red" onclick="boothSupport('${epic}','Not With Us')">Not With Us</button>
    <button class="btn-sm btn-yellow" onclick="boothSupport('${epic}','Neutral')">Neutral</button>
    <button class="btn-sm btn-purple" onclick="boothFlag('${epic}')">🚩 Flag</button>
</div>
</td>

<td>
<textarea id="boothRemark_${epic}" class="remark-box" style="min-width:160px;height:44px;">${p.Remarks || ""}</textarea>
<button class="btn-sm btn-blue" style="margin-top:4px;" onclick="boothSaveRemark('${epic}')">💾 Save</button>
</td>

<td>
<input id="mobile_${epic}" class="mobile-input" type="tel" maxlength="15" style="min-width:140px;" placeholder="Mobile number" value="${p.Mobile_No || ""}">
<button class="btn-sm btn-blue" style="margin-top:4px;" onclick="boothSaveMobile('${epic}')">💾 Save</button>
</td>

<td>
<input id="flagdate_${epic}" class="mobile-input" type="text" maxlength="20" style="min-width:140px;" placeholder="e.g. ${todayDisplayString()}" value="${p.Flag_Date || ""}">
<button class="btn-sm btn-blue" style="margin-top:4px;" onclick="boothSaveFlagDate('${epic}')">💾 Save</button>
</td>

</tr>

`;

});

html+=`

</table>

</div>

`;

allHtml.push(html);

});

container.innerHTML = allHtml.join("");

}

// ======================================================
// PER-PERSON ACTIONS (Booth Analysis) - same idea as
// Family Search / Dashboard: update the in-memory list AND
// save the change to the server so it shows up everywhere
// (Dashboard, Reports, Excel export).
// ======================================================

async function boothSupport(epic, status){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) {
        voter.Leaning = status;
        if (status === "With Us") voter.Party = "BJP";
        if (status === "Neutral") voter.Party = "";
    }
    dashboard();
    showBooth();
    await updateVoter(epic, { Leaning: status, Party: voter ? voter.Party : "" });
    toast("Support updated to \"" + status + "\"");
}

async function boothSetParty(epic, party){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Party = party;
    await updateVoter(epic, { Party: party });
    toast(party ? ("Party set to \"" + party + "\"") : "Party cleared");
}

async function boothSaveMobile(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("mobile_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Mobile_No = text;
    await updateVoter(epic, { Mobile_No: text });
    toast("Mobile number saved");
}

async function boothFlag(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Flag = "Yes";
    dashboard();
    let res = await updateVoter(epic, { Flag: "Yes" });
    if (voter && res && res.voter && res.voter.Flag_Date) voter.Flag_Date = res.voter.Flag_Date;
    showBooth();
    toast("Person flagged");
}

async function boothSaveFlagDate(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("flagdate_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Flag_Date = text;
    await updateVoter(epic, { Flag_Date: text });
    toast("Flag date saved");
}

async function boothFollow(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Follow_Up = "Yes";
    dashboard();
    await updateVoter(epic, { Follow_Up: "Yes" });
    toast("Follow up added");
}

async function boothVerify(epic, status){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Data_Verification_Status = status;
    await updateVoter(epic, { Data_Verification_Status: status });
    toast("Marked as \"" + status + "\"");
}

async function boothSaveRemark(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("boothRemark_" + epic);
    let text = box ? box.value : "";
    if (voter) voter.Remarks = text;
    await updateVoter(epic, { Remarks: text });
    toast("Remark saved");
}

// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so this page's table/KPIs stay in sync too.
let govisRefreshHook = function(){
    dashboard();
    showBooth();
};
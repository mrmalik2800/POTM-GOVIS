let voters=[];
let current=[];

async function loadReport(){

voters=await fetchVoters();

current=[...voters];

generateReport();

}

loadReport();

function generateReport(){

let type=document.getElementById("reportType").value;

let name=document.getElementById("searchName").value.toLowerCase();

let house=document.getElementById("searchHouse").value.trim();

current=voters.filter(v=>{

let ok=true;

if(type=="With Us")

ok=ok&&v.Leaning=="With Us";

if(type=="Not With Us")

ok=ok&&v.Leaning=="Not With Us";

if(type=="Neutral")

ok=ok&&v.Leaning=="Neutral";

if(type=="FLAG")

ok=ok&&v.Flag=="Yes";

if(type=="FOLLOW")

ok=ok&&v.Follow_Up=="Yes";

if(name!="")

ok=ok&&v.Name.toLowerCase().includes(name);

if(house!="")

ok=ok&&String(v["House No"]).trim()==house;

return ok;

});

renderTable();

summary();

}

function summary(){

let total=voters.length;

setKPI("totalRecords", current.length, total);

setKPI("withCount", current.filter(v=>v.Leaning=="With Us").length, total);

setKPI("neutralCount", current.filter(v=>v.Leaning=="Neutral").length, total);

setKPI("withoutCount", current.filter(v=>v.Leaning=="Not With Us").length, total);

}

function renderTable(){

let tbody=document.querySelector("#reportTable tbody");

// Build every row as a string first, then set innerHTML ONCE.
// (Appending with tbody.innerHTML += "..." inside a loop forces the
// browser to re-parse the whole growing table on every single row,
// which is fine for a handful of rows but freezes the tab solid
// once the list is thousands of voters long - that's what caused
// the "Page Unresponsive" dialog with the full 27k+ voter dataset.)
let rows = current.map(v => `

<tr>

<td>${voterNameLink(v)}</td>

<td>${v["House No"]}</td>

<td>${v.Villages}</td>

<td>${v["Booth no."]}</td>

<td>${v.Gender}</td>

<td>${v.Age}</td>

<td>${v.Leaning}</td>

<td>${v.Flag||""}</td>

<td>${v.Follow_Up||""}</td>

<td>${v.Remarks||""}</td>

</tr>

`);

tbody.innerHTML = rows.join("");

}

function exportCSV(){

let csv=[];

let rows=document.querySelectorAll("#reportTable tr");

rows.forEach(function(row){

let cols=row.querySelectorAll("td,th");

let arr=[];

cols.forEach(function(col){

arr.push(col.innerText);

});

csv.push(arr.join(","));

});

let blob=new Blob([csv.join("\n")],{type:"text/csv"});

let a=document.createElement("a");

a.href=URL.createObjectURL(blob);

a.download="Election_Report.csv";

a.click();

}
// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so this page's table/KPIs stay in sync too.
let govisRefreshHook = generateReport;

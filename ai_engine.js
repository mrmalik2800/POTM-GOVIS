// =====================================================
// AI ELECTION INTELLIGENCE ENGINE
// =====================================================


let aiVoters=[];


// Load database

async function loadAIEngine(){


// Always read the live server dataset so this matches whatever
// was just flagged / remarked / changed on the Dashboard or
// Family Search pages.
aiVoters=await fetchVoters();


generateAIAnalysis();


let recBox=document.getElementById("aiRecommendation");

if(recBox){

recBox.innerHTML=getAIRecommendation();

}


}


loadAIEngine();




// =====================================================
// MAIN AI ANALYSIS
// =====================================================


function generateAIAnalysis(){


calculatePriority();


calculateBoothRisk();


calculateVillageRanking();


}



// =====================================================
// VOTER PRIORITY SCORE
// =====================================================


function calculatePriority(){



aiVoters.forEach(v=>{


let score=0;



// Neutral voters are most valuable

if(v.Leaning=="Neutral"){

score+=50;

}



// Previous opposition

if(v.Leaning=="Not With Us"){

score+=40;

}



// Follow up required

if(v.Follow_Up=="Yes"){

score+=20;

}



// Flagged person

if(v.Flag=="Yes"){

score+=30;

}



// Age priority

if(Number(v.Age)>=60){

score+=15;

}



// Family size impact

let family=aiVoters.filter(

x=>

String(x["House No"])===

String(v["House No"])

);



if(family.length>=5){

score+=20;

}



v.AI_Score=score;



if(score>=70){

v.Priority="HIGH";

}

else if(score>=40){

v.Priority="MEDIUM";

}

else{

v.Priority="LOW";

}



});



localStorage.setItem(

"voter_data",

JSON.stringify(aiVoters)

);



}



// =====================================================
// BOOTH RISK ANALYSIS
// =====================================================


function calculateBoothRisk(){


let booths={};



aiVoters.forEach(v=>{


let booth=v["Booth no."];



if(!booths[booth]){


booths[booth]={

total:0,

neutral:0,

against:0,

support:0

};


}



booths[booth].total++;



if(v.Leaning=="Neutral")

booths[booth].neutral++;



if(v.Leaning=="Not With Us")

booths[booth].against++;



if(v.Leaning=="With Us")

booths[booth].support++;



});




Object.keys(booths).forEach(b=>{


let data=booths[b];



let risk=

(
(data.neutral*40)+

(data.against*50)

)/data.total;



data.risk=Math.round(risk);



if(data.risk>60){

data.status="HIGH RISK";

}

else if(data.risk>30){

data.status="MEDIUM";

}

else{

data.status="SAFE";

}



});



localStorage.setItem(

"booth_ai",

JSON.stringify(booths)

);



}



// =====================================================
// VILLAGE RANKING
// =====================================================


function calculateVillageRanking(){



let villages={};



aiVoters.forEach(v=>{


let village=v.Villages;



if(!villages[village]){


villages[village]={

total:0,

support:0,

neutral:0,

against:0

};


}



villages[village].total++;



if(v.Leaning=="With Us")

villages[village].support++;


if(v.Leaning=="Neutral")

villages[village].neutral++;


if(v.Leaning=="Not With Us")

villages[village].against++;



});




Object.keys(villages).forEach(v=>{


let d=villages[v];



d.score=Math.round(

(
d.support*100+

d.neutral*50

)/d.total

);



if(d.score>=70)

d.category="Strong";


else if(d.score>=40)

d.category="Swing";


else

d.category="Weak";



});



localStorage.setItem(

"village_ai",

JSON.stringify(villages)

);



}



// =====================================================
// AI RECOMMENDATION ENGINE
// =====================================================


function getAIRecommendation(){



let neutral=

aiVoters.filter(

v=>v.Leaning=="Neutral"

).length;



let against=

aiVoters.filter(

v=>v.Leaning=="Not With Us"

).length;



let support=

aiVoters.filter(

v=>v.Leaning=="With Us"

).length;



let message="";



if(neutral>support){


message=

`
⚠️ Focus Area:

<br><br>

Large neutral population detected.

<br>

Recommended Action:

<ul>

<li>Door-to-door interaction</li>

<li>Local influencer meetings</li>

<li>Family level discussion</li>

</ul>

`;

}


else if(against>support){


message=

`
🚨 Warning:

<br><br>

Opposition influence is high.

<br>

Recommended Action:

<ul>

<li>Identify major households</li>

<li>Increase follow-up visits</li>

<li>Resolve local issues</li>

</ul>

`;

}



else{


message=

`
✅ Positive Trend:

<br><br>

Support base is strong.

<br>

Recommended Action:

<ul>

<li>Maintain supporter connection</li>

<li>Mobilize volunteers</li>

<li>Increase turnout</li>

</ul>

`;

}



return message;



}
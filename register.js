// ======================================================
// GOVIS - REGISTER.JS
// 3-step registration: mobile -> OTP -> details + password.
// After registering, log in with your Mobile No as the
// username, the password you chose here, and role
// "Field Worker".
// ======================================================

let verifiedMobile = "";

function showMsg(text, ok) {
    const msg = document.getElementById("regMsg");
    msg.style.color = ok ? "#c6f6d5" : "#ffcccc";
    msg.textContent = text;
}

function backToStep1() {
    document.getElementById("step1").style.display = "block";
    document.getElementById("step2").style.display = "none";
    document.getElementById("step3").style.display = "none";
    showMsg("", true);
}

// ---------- STEP 1: send OTP ----------
async function sendOtp() {
    const mobile = document.getElementById("regMobile").value.trim();

    if (!/^[0-9]{10}$/.test(mobile)) {
        showMsg("Enter a valid 10-digit Mobile No", false);
        return;
    }

    try {
        const res = await fetch("/api/send_otp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mobile })
        });
        const data = await res.json();

        if (data.status === "success") {
            document.getElementById("step1").style.display = "none";
            document.getElementById("step2").style.display = "block";
            document.getElementById("otpMobileDisplay").textContent = mobile;

            // DEMO MODE: no real SMS gateway is connected yet, so the
            // server echoes the OTP back here just so you can test the
            // flow. Remove this once a real SMS provider is wired up.
            if (data.demo_otp) {
                showMsg("DEMO MODE - your OTP is " + data.demo_otp, true);
            } else {
                showMsg("OTP sent!", true);
            }
        } else {
            showMsg(data.message || "Could not send OTP", false);
        }
    } catch (e) {
        showMsg("Could not reach the server - is server.py running?", false);
    }
}

// ---------- STEP 2: verify OTP ----------
async function verifyOtp() {
    const mobile = document.getElementById("regMobile").value.trim();
    const otp = document.getElementById("regOtp").value.trim();

    if (!otp) {
        showMsg("Enter the OTP", false);
        return;
    }

    try {
        const res = await fetch("/api/verify_otp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mobile, otp })
        });
        const data = await res.json();

        if (data.status === "success") {
            verifiedMobile = mobile;
            document.getElementById("step2").style.display = "none";
            document.getElementById("step3").style.display = "block";
            showMsg("Mobile verified! Complete your details below.", true);
        } else {
            showMsg(data.message || "Incorrect OTP", false);
        }
    } catch (e) {
        showMsg("Could not reach the server - is server.py running?", false);
    }
}

// ---------- STEP 3: details + password ----------
async function registerUser(){
    let name     = document.getElementById("regName").value.trim();
    let role     = document.getElementById("regRole").value;
    let epic     = document.getElementById("regEpic").value.trim();
    let gender   = document.getElementById("regGender").value.trim();
    let age      = document.getElementById("regAge").value.trim();
    let assembly = document.getElementById("regAssembly").value.trim();
    let booth    = document.getElementById("regBooth").value.trim();
    let password = document.getElementById("regPassword").value;
    let confirm  = document.getElementById("regPasswordConfirm").value;

    if (!epic) { showMsg("EPIC No is mandatory", false); return; }
    if (!booth) { showMsg("Booth No is mandatory", false); return; }
    if (!password || password.length < 6) {
        showMsg("Password must be at least 6 characters", false);
        return;
    }
    if (password !== confirm) {
        showMsg("Passwords do not match", false);
        return;
    }

    let payload = {
        "Name": name,
        "Role": role,
        "EPIC No": epic,
        "Gender": gender,
        "Age": age,
        "Mobile No": verifiedMobile,
        "Assembly": assembly,
        "Booth No": booth,
        "password": password
    };

    try {
        let res = await fetch("/api/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        let data = await res.json();

        if (data.status === "success") {
            showMsg("Registration successful! An Admin must approve your account " +
                    "before you can log in - redirecting to login...", true);
            setTimeout(function(){ window.location.href = "login.html"; }, 2600);
        } else {
            showMsg(data.message || "Registration failed", false);
        }
    } catch (e) {
        showMsg("Could not reach the server - is server.py running?", false);
    }
}

// Login now calls the server, which checks a securely-hashed password
// and starts a real session - the browser no longer holds the
// credentials or makes the login decision itself.

async function login() {
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value.trim();
    const role = document.getElementById("role").value.trim();

    const errorBox = document.getElementById("error");
    errorBox.innerHTML = "";

    try {
        const res = await fetch("/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, role })
        });

        const result = await res.json();

        if (res.ok && result.status === "success") {
            // Kept so existing pages that read this for UI role-gating
            // keep working - the actual security check now happens on
            // the server via the session cookie, this is just for display.
            localStorage.setItem("login", "true");
            localStorage.setItem("user_role", result.role);

            // Admin lands on the full Dashboard. Field Worker logins only
            // have Family Search, so they land there. Booth Officer logins
            // have Booth Analysis / Assembly Analysis / Party Support (not
            // Family Search), so they land on Booth Analysis.
            let landingPage = "family.html";
            if (result.role === "Admin") landingPage = "dashboard.html";
            else if (result.role === "Booth Officer") landingPage = "booth.html";
            window.location.href = landingPage;
        } else {
            errorBox.innerHTML = result.message || "Invalid Login Details";
        }
    } catch (err) {
        errorBox.innerHTML = "Could not reach the server. Please try again.";
    }
}

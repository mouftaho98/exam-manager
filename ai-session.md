# AI Interaction Record

This file provides the detailed record referenced by the "AI Assistance & Verification" section of [README.md](README.md). It documents three AI interactions that influenced the project’s development: configuring public HTTPS, implementing student ID card scanning, and designing the exam seating algorithm. Each entry includes the original prompt, a summary of the AI’s response, and how our team evaluated, adapted, and verified its recommendations. Relevant implementation files, tests, and commits are referenced throughout.

---

## Session 1: Serving the app over public HTTPS on DigitalOcean Kubernetes

### Prompt

```
Our Exam Day Manager application is deployed on DigitalOcean Kubernetes (DOKS). The React frontend and Node.js API currently use separate Kubernetes LoadBalancer Services and are accessible over HTTP.
We need to enable HTTPS because the application uses phone cameras to scan student ID cards, and browser camera access requires a secure context. We already have two DuckDNS domains:
uoft-rollcall.duckdns.org (frontend)
uoft-rollcall-api.duckdns.org (API)
The backend also uses Socket.IO for real-time attendance updates, so WebSocket connections must continue working over HTTPS.
What is the simplest reliable approach to configure HTTPS using free Let's Encrypt certificates on DOKS? Please compare the available options, recommend the most suitable one for our project, and explain why.
```

### AI Response

The AI compared several approaches, including (a) cert-manager with an NGINX ingress controller, (b) DigitalOcean's managed load balancer certificates, (c) TLS termination within each application, and (d) alternative ingress controllers.
It recommended using cert-manager with Let's Encrypt HTTP-01 challenges and an NGINX ingress controller to provide HTTPS for both the frontend and API. The proposed solution involved configuring a Kubernetes Ingress resource with TLS settings for both DuckDNS domains and pointing both domains to the ingress load balancer. It also addressed supporting secure Socket.IO connections over HTTPS.

### What Your Team Did With It

- **Useful:** We kept the AI's recommendation to use cert-manager, Let's Encrypt, HTTP-01 challenges, and a single public entry point with both DuckDNS domains pointing to the same IP. We also followed its suggestion to test with Let's Encrypt staging before production. [`issuers.yaml`](k8s/gateway/issuers.yaml) defines both staging and production issuers, and [`gateway.yaml`](k8s/gateway/gateway.yaml) documents how to switch between them.
- **Incorrect / incomplete:** The AI suggested ingress-nginx, but we found that the project had been retired in March 2026. Instead, we used DigitalOcean Kubernetes' managed Cilium Gateway API implementation, replacing the proposed Ingress with Gateway and HTTPRoute resources ([`gateway.yaml`](k8s/gateway/gateway.yaml), [`routes.yaml`](k8s/gateway/routes.yaml)). This let us replace the two existing public load balancers with a single Gateway load balancer, reducing infrastructure costs ([`docs/domain.md`](docs/domain.md#https)).
- **Verification:** We applied the certificate issuers first and confirmed successful certificate issuance before enabling the HTTP-to-HTTPS redirect ([`redirect.yaml`](k8s/gateway/redirect.yaml)). We chose this order to avoid interfering with the HTTP-01 challenges. We then verified that Socket.IO still worked through the Gateway by checking live attendance updates on the deployed `https://` site. Our API real-time tests ([`api/test/realtime.test.ts`](api/test/realtime.test.ts)) cover the Socket.IO logic, but they run against a local HTTP server, so they could not confirm the Gateway. The implementation was recorded in commit `2c807f1`.

---

## Session 2: Scanning student ID cards with the phone camera

### Prompt

```
Our proctors check students in on their phones. Instead of typing a student number we
want to scan the code on the student's ID card with the phone camera, in our React +
Vite app (Mantine UI). Which library should we use, how do we open the back camera,
and how should the scanned value reach our check-in API?
```

### AI Response

The AI recommended `html5-qrcode`, with a small React component that creates an `Html5Qrcode` instance, calls `start({ facingMode: "environment" })` and passes the decoded text to a callback. It described this as "QR code scanning". It suggested sending the decoded value to the check-in endpoint as the student's ID.

### What Your Team Did With It

- **Useful:** The library choice and the camera pattern worked. [`CardScanner.tsx`](web/src/components/CardScanner.tsx) follows it: back camera, a callback with the decoded text, and cleanup that stops the camera when the modal closes.
- **Incorrect / incomplete:** The AI assumed student ID cards contained QR codes rather than one-dimensional barcodes. We restricted the scanner to linear formats using `formatsToSupport` and added a `studentNumber` option to the check-in API so a scanned card or typed number can be matched without knowing the internal database ID (commit `bd5fe03`). Searching by name or email still checks in by `studentId`. The AI also overlooked the browser's secure context requirement for camera access, which led directly to Session 1. The comment at the top of `CardScanner.tsx` now documents this requirement.
- **Verification:** We verified that the updated check-in API accepts student numbers through automated tests in [`api/test/checkin.test.ts`](api/test/checkin.test.ts). We addressed the camera access limitation by enabling HTTPS, as described in Session 1, and retained manual student number entry as a fallback (First added in commit `50d80a6`; manual entry and name/email search are now on the exam check-in page).


---

## Session 3: Designing the exam seating algorithm

### Prompt

```
Write a seat assignment function for exam rooms. Input: a list of seats (row, col,
accessible, left-handed, broken) and a list of students (needs accessible seat,
left-handed). Rules: never use broken seats, accessible students must get accessible
seats, left-handed students get left-handed seats, and everyone else should be spread
out so students are not sitting next to each other when the room has space. It must be
a pure function so we can unit test it, and the result must be reproducible.
```

### AI Response

The AI proposed a pure function `assignSeats(seats, students)`. It filtered out broken seats, grouped students by need (accessible first, then left-handed, then everyone else), shuffled each group, and assigned seats one by one. For spacing, it suggested skipping every second seat in a row. For special students with no matching seat left, it threw an error.

### What Your Team Did With It

- **Useful:** The structure was a good starting point: a pure function with no database access, priority groups, and shuffling. We kept all three and added a seeded random generator (`seededRandom`) to ensure reproducibility, allowing the same inputs and seed to produce the same seating arrangement ([`api/src/seating.ts`](api/src/seating.ts)).
- **Incorrect / incomplete:** (1) Skipping every second seat in a row only spaces students sideways, not front to back, and does not handle irregular room layouts effectively. We replaced it with a scoring mechanism based on the number of occupied neighbouring seats (left, right, front, behind), followed by a checkerboard preference. This prioritizes non-adjacent seating when sufficient seats are available and minimizes adjacent placements as rooms fill up. (2) Throwing an error when accessible or left-handed seats ran out would prevent instructors from generating a seating arrangement. Instead, we implemented a fallback that assigns the best available ordinary seat and generates a warning for the instructor to review and resolve. Special seats are also reserved for students who need them while ordinary seats remain available.
- **Verification:** We wrote automated tests covering cases the AI's initial solution did not handle ([`api/test/seating.test.ts`](api/test/seating.test.ts)), including no adjacent pairs in a half-full room, irregular room layouts, fully occupied rooms, broken seats, unavailable special seats, fallback warnings, multiple rooms, and reproducibility using the same seed. We also tested scalability with 600 students across three large rooms. Reviewing the implementation through a pull request led to further improvements ("api: address review on seating").

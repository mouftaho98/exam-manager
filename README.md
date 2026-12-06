# RollCall: Exam Seating and Live Check-In

A cloud-native exam-day manager for university courses: automatic exam seating and live, multi-room check-in.

ECE1779 Introduction to Cloud Computing, Fall 2026, University of Toronto.

**Live site:** https://uoft-rollcall.duckdns.org

## Team Information

| Name | Student number | Email |
|---|---|---|
| Omar Mouftah | 1003362130 | omar.mouftah@mail.utoronto.ca |
| Ahmed Afifi | 1003139873 | ahmed.afifi@mail.utoronto.ca |
| Mohammed Abdulmunem | 1003237516 | mo.abdulmunem@mail.utoronto.ca |

## Motivation

In a previous course, students had to wait outside the exam room so that left-handed students could be seated first. The exam started late, and students who were already stressed were confused. We wanted students to simply show up, check in and be seated.

Running an exam for a large course is a logistics problem. Staff split students across rooms, space out seats to discourage copying, and give students with accessible or left-handed needs suitable seats. On exam day, proctors in each room record attendance on paper or in spreadsheets and can't see the other rooms. Hundreds of students arrive within 10 to 15 minutes, so students in the wrong room, or recorded twice, are often caught only afterwards, if at all.

The problem affects instructors, who upload rosters and rooms; proctors and TAs, who check students in; and students, who need to know their seat in advance. Accurate records also matter to academic integrity offices.

It matters because spaced, randomized seating reduces copying, accurate records support integrity investigations, and accessibility needs must be handled deliberately rather than by chance. The workload also suits the cloud: traffic is bursty, the data is sensitive, and updates must reach every room in real time.

Existing tools each cover part of the problem for one institution: U of T's Exam Invigilation app (card-scan check-in on dedicated tablets), Waterloo's Odyssey and Berkeley's seating tool (seat assignment), UC Davis's LupSeat (a desktop seating-chart generator) and Illinois's ATLAS (card-scan check-in). Among the tools we found, none combined seat generation with live multi-room check-in. RollCall does both, and needs only a roster, a list of rooms and the proctors' own phones.

## Objectives

Our goal was to build a cloud-hosted exam-day manager that any course can use, from seating through attendance. Specifically, we aimed to:

- let instructors set up an exam with only a roster and a list of rooms;
- assign seats automatically and fairly, respecting accessibility and left-handed needs;
- let proctors check students in from their own phones, with live attendance across all rooms;
- handle bursts of hundreds of check-ins by scaling automatically;
- guarantee correct records, with no double check-ins or seat conflicts, even when requests are retried;
- keep data safe across restarts and redeployments, and deploy changes automatically and safely.

## Technical Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 22, TypeScript, Express 5, Prisma (database access and migrations), JWT authentication, Socket.IO |
| Frontend | React 18, Vite, Mantine components, served as static files by nginx |
| Database | PostgreSQL 16 |
| Live updates | Redis 7, relaying events between API pods through Socket.IO's Redis adapter |
| Containers | Docker, one container per component; Docker Compose for the full local stack |
| Orchestration | Kubernetes on DigitalOcean (DOKS) |
| Ingress and HTTPS | Cilium Gateway, cert-manager, Let's Encrypt |
| Monitoring | DigitalOcean metrics and alerts, metrics-server, health probes, a health-check CronJob |
| CI/CD and testing | GitHub Actions, Vitest, Playwright, k6 |

We chose **Kubernetes over Docker Swarm**. Kubernetes has built-in autoscaling through the Horizontal Pod Autoscaler, which our check-in bursts need, and first-class support for persistent volumes. Postgres runs as a StatefulSet backed by a DigitalOcean block volume.

Public traffic enters through a Cilium Gateway, which serves HTTPS with Let's Encrypt certificates managed by cert-manager. HTTPS is required for phone cameras to scan student cards.

## Features

### Accounts and Roles

Users register with an email and password and sign in with a JWT token. Roles are set per course offering, so the same person can be an instructor in one course and a proctor or student in another. Anyone can request instructor access, but an admin must approve it before they can create courses.

<p align="center">
  <img src="docs/images/login.png" width="550" alt="Login Interface">
  <br>
  <em>Figure 1: RollCall user authentication interface.</em>
</p>

---

### Courses, Offerings and Rosters

Instructors create a course (for example ECE1779) and a term offering (for example Fall 2026). They upload a CSV roster, which adds every student and creates an invite link for each, and they invite proctors and co-instructors the same way. Students set their own accessibility and left-handed needs in their profile.

<p align="center">
  <img src="docs/images/courses.png" width="800" alt="Course Management">
  <br>
  <em>Figure 2: Course creation and management interface.</em>
</p>

<p align="center">
  <img src="docs/images/roster.png" width="800" alt="Roster Management">
  <br>
  <em>Figure 3: Course roster management, role assignments, user invitations and individual seating requirements.</em>
</p>

---

### Room Builder

Staff build reusable room layouts row by row, including aisles, and mark individual seats as accessible, left-handed or broken. Rooms are shared between courses.

<p align="center">
  <img src="docs/images/room-builder.png" width="800" alt="Room Builder">
  <br>
  <em>Figure 4: Interactive room builder with configurable seating layouts and special seating options.</em>
</p>

---

### Automatic Seating

For each exam, the instructor picks rooms and generates seating. Students who need accessible seats are placed first, then left-handed students, then everyone else at random. The algorithm leaves an empty seat between students when space allows and never uses broken seats. If a room lacks enough special seats, it warns the instructor rather than failing. Staff can then move, swap or unseat students.

<p align="center">
  <img src="docs/images/seating.png" width="800" alt="Exam Seating Map">
  <br>
  <em>Figure 5: Generated exam seating map showing student assignments, seat spacing and colour-coded attendance status.</em>
</p>

---

### Student View

Each student can see their exam, room and seat on a map before exam day.

<p align="center">
  <img src="docs/images/student-view.png" width="800" alt="Student Dashboard">
  <br>
  <em>Figure 6: Student dashboard displaying exam schedules, assigned seats, check-in status, enrolled courses and personal seating requirements.</em>
</p>

---

### Exam-Day Check-In

Proctors check students in from their phones, either by scanning the barcode on the student's ID card with the phone camera or by searching for the student by name, email or student number. The app shows the student's seat, or tells the proctor which room the student actually belongs in. Check-in is idempotent: checking in the same student twice returns "already checked in" instead of creating a duplicate.

### Live Attendance Dashboard

Instructors and proctors see every room's seat map and counts, and which students are still missing. These update in real time as check-ins happen in any room.

<p align="center">
  <img src="docs/images/check-in.png" width="800" alt="Exam Check-in and Live Attendance">
  <br>
  <em>Figure 7: Exam-day check-in interface with ID card scanning, manual search and real-time attendance tracking.</em>
</p>

---

### How this meets the course requirements

- **Containerization:** each component is a Docker image, and Docker Compose runs the full stack locally.
- **State management:** PostgreSQL stores all data on a DigitalOcean block volume, through a StatefulSet and a PersistentVolumeClaim, so data survives restarts and redeploys.
- **Deployment:** DigitalOcean Kubernetes, with images in DigitalOcean Container Registry.
- **Orchestration:** Kubernetes Deployments, Services, a StatefulSet and Secrets, with two or more API replicas behind a load balancer.
- **Monitoring:** DigitalOcean metrics and alerts, metrics-server, health probes and a health-check CronJob.

### Advanced features

- **Real-time functionality:** Socket.IO with one room per exam. The Redis adapter relays events between API pods, so a check-in handled by one pod reaches dashboards connected to another.
- **Auto-scaling and high availability:** a Horizontal Pod Autoscaler scales the API from 2 to 6 pods at 70% CPU. Readiness and liveness probes remove or restart unhealthy pods.
- **Security:** JWT authentication, hashed passwords, per-offering role checks on every request, HTTPS through cert-manager and Let's Encrypt, credentials in Kubernetes Secrets, and non-root containers.
- **CI/CD:** GitHub Actions runs the API and UI tests, builds and pushes images, deploys by image digest, smoke-tests the live site, and rolls back automatically on failure.

## User Guide

The app is live at https://uoft-rollcall.duckdns.org. Screenshots of the main application features are provided in the [Features](#features) section. The following instructions can be followed directly on the deployed application.

### Test accounts

New instructor accounts need admin approval before they can create courses, and only our team can approve them. For ease of use, we provide an instructor account that is already approved, plus a proctor account. Both hold test data only:

| Role | Email | Password |
|---|---|---|
| Instructor | instructor1@gmail.com | test1234 |
| Proctor | proctor1@gmail.com | test1234 |

### Sign-up and roles

From the login page, users can sign in or create an account. Students sign up normally. Instructors tick the instructor box when signing up, which sends a request that a site admin (currently our team) must approve. Users who already have an account can also request instructor access from their dashboard.

Proctors sign up like students first. An instructor then invites them to a course as a proctor, or changes their role to proctor.

Left-handed and accessibility needs can be set when creating the account, or changed later on the dashboard.

### Rooms

Instructors and proctors create rooms from the **Rooms** tab in the top bar:

1. Enter the room name, building, and the number of rows and columns.
2. To mark seats, choose a feature from the **Draw** list (accessible, left-handed or broken) and click the seats to change.
3. To remove a seat, choose **Seats** and click a filled seat. This allows aisles, missing seats and non-rectangular rooms.
4. Click **Create room**.

Clicking a room in the list at the bottom of the page opens it, where its layout can be edited. A room can't be edited while students are seated in it for an exam. All instructors and proctors can see every room, but only the room's creator can edit it.

### Courses and offerings

Only instructors can create courses. On the **Courses** page, enter a course code and name and click **Create course**, then add an offering for a year and term. Instructors only see the offerings they belong to.

Inside an offering:

- **Roster Upload tab:** upload a CSV of students to add them all at once.
- **People tab:** add people one at a time, edit a student's settings, or change a member's role (for example to proctor or instructor).
- **Invite links:** each person added gets an invite link to join the course. For now the link has to be sent manually; sending it by email is planned.
- **Exams tab:** create an exam with its date, time and duration, and choose its rooms. Rooms already booked at that time are greyed out to prevent double booking.

### Exams

Created exams appear in the offering's **Exams** tab. Opening one goes to its check-in page.

- **Setup.** The **Exam setup** button (top right) lets instructors edit the exam's details and rooms, and generate or clear the seating. Seating places accessible and left-handed students first, then everyone else at random, keeping students spaced apart as much as possible. If a room can't satisfy every constraint, seating is still generated with a warning.
- **Viewing seating.** On the exam page, seating can be shown as a list or as a map. Students see their own seat from their own view of the site.
- **Exam-day check-in.** Instructors and proctors pick the room they are in, then find a student by typing their student number, scanning their student card (still somewhat unreliable), or searching by name or email. The student immediately shows as checked in for every instructor and proctor, wherever they are and whichever API pod they are connected to.
- **Last-minute changes.** On exam day, staff can move a student or swap two students by clicking their seats on the map.

## Development Guide

### 1. Environment setup and configuration

Requirement: Docker with Docker Compose (Docker Desktop or OrbStack).

Clone the repository and create the environment file:

```bash
git clone https://github.com/mouftaho98/exam-manager.git
cd exam-manager
cp .env.example .env
```

`.env` holds the local configuration and is not committed to Git. The default values work as they are. If you change `POSTGRES_PASSWORD`, update the password inside `DATABASE_URL` to match. `JWT_SECRET` can be any long random string.

Start the application:

```bash
docker compose up --build
```

This starts four containers:

| Container | What it is | Address |
|---|---|---|
| `web` | the React app | http://localhost:5173 |
| `api` | the Express and Socket.IO server | http://localhost:3000 |
| `postgres` | the database | |
| `redis` | relays live updates | |

### 2. Database initialization

No manual setup is needed. The API waits until Postgres is healthy, then applies all database migrations before starting.

To confirm the API and database are ready, both of these should return `{"ok":true}`:

```bash
curl http://localhost:3000/health
```

```bash
curl http://localhost:3000/ready
```

Then create an admin account:

1. Register an account at http://localhost:5173.
2. Make it an admin:
   ```bash
   docker compose exec api node dist/scripts/make-admin.js your-email@example.com
   ```
3. Sign in again or refresh. You can now create courses, rooms and exams, and approve instructor requests in the **Admin** tab.

### 3. Storage configuration

Postgres stores its data in a Docker volume named `pgdata`, defined in `docker-compose.yml`, so data survives container restarts. To check this:

1. Create some data in the app, such as a room.
2. Restart the database:
   ```bash
   docker compose restart postgres
   ```
3. Refresh the app. The room is still there.

To reset the database completely, run `docker compose down -v`. This deletes all data.

On the cluster, the same data lives on a 10 GB DigitalOcean block volume attached to the Postgres StatefulSet (`k8s/postgres.yaml`).

### 4. Local development and testing

To check the main workflow:

1. **Course:** as the admin, go to **Courses**, create a course, then add an offering for a term.
2. **Roster:** in the offering's **Roster Upload** tab, upload a CSV with the columns `email`, `student_number`, `first_name`, `last_name`. The students appear in the **People** tab.
3. **Room:** go to **Rooms** and create a room. Mark a few seats as accessible, left-handed or broken.
4. **Exam and seating:** in the offering's **Exams** tab, create an exam in that room. Open **Exam setup** and generate the seating. Check that accessible and left-handed students are in matching seats, nobody is in a broken seat, and students are spaced apart.
5. **Live check-in:** open the exam's check-in page in two browser windows side by side. In one, check a student in by searching their name or student number. The student shows as checked in in the other window right away.
6. **Duplicate check-in:** check the same student in again. The app reports that they are already checked in instead of creating a duplicate.

Automated tests are also included (optional):

- **API tests:** run `npm test` in `api/`.
- **UI tests (Playwright):** run `npm test` in `e2e/`.

See [api/README.md](api/README.md) and [e2e/README.md](e2e/README.md) for the setup each one needs.

## Deployment Information

The application runs on DigitalOcean Kubernetes:

| What | URL |
|---|---|
| Web app | https://uoft-rollcall.duckdns.org |
| API | https://uoft-rollcall-api.duckdns.org |
| API liveness (the process is running) | https://uoft-rollcall-api.duckdns.org/health |
| API readiness (the API can reach the database) | https://uoft-rollcall-api.duckdns.org/ready |

Both addresses are served over HTTPS through one public entry point: a Cilium Gateway behind a single DigitalOcean load balancer, with Let's Encrypt certificates that cert-manager renews automatically. HTTP requests are redirected to HTTPS. The cluster runs in DigitalOcean's Toronto region (tor1) on two worker nodes. Every push to `main` is tested and deployed automatically by GitHub Actions.

Test accounts for grading are listed in the [User Guide](#test-accounts). The full deployment runbook is in [docs/deployment.md](docs/deployment.md), and the Kubernetes manifests are in [`k8s/`](k8s/).

## AI Assistance & Verification (Summary)

We used AI tools to help with architecture exploration, Docker and Kubernetes configuration, feature implementation, algorithm design and troubleshooting. Three meaningful contributions were configuring public HTTPS on DigitalOcean Kubernetes, implementing student ID card scanning with phone cameras, and designing the exam seating algorithm.

We evaluated AI recommendations critically rather than adopting them directly. For example, the AI recommended ingress-nginx for HTTPS. After finding that ingress-nginx had been retired, we used DigitalOcean's Cilium Gateway API implementation instead, keeping cert-manager and Let's Encrypt for certificates.

We verified our implementations with automated tests, manual testing of the deployed application, successful TLS certificate issuance and code review. This included checking real-time Socket.IO attendance updates over HTTPS, validating student-number check-ins through API tests, and testing the seating algorithm across different room layouts, seating constraints, reproducibility with a fixed seed, and a large case of 600 students across three rooms.

The prompts, AI responses, limitations found, decisions and verification methods are in [ai-session.md](ai-session.md).

## Individual Contributions

These are summarized from our Git history. Two members committed under more than one name: Ahmed Afifi as **fofana22** and **Ahmed Afifi**, and Mohammed Abdulmunem as **mohammed-abdulmunem** and **Mohammed Abdulmunem**. Excluding merge commits on `main`, the counts are Omar 35, Ahmed 33 and Mohammed 9. These reflect how each person split their work into commits, not the size of the work.

Our initial plan split the work by layer: Omar on the backend and database, Ahmed on the frontend and real-time features, and Mohammed on cloud infrastructure. In practice, all three of us also worked on integration and testing.

### Omar Mouftah: backend, testing and CI/CD

- Set up the repository structure and the architecture diagram.
- Built the Express and Prisma API: accounts and JWT authentication, courses and term offerings, invites and CSV roster upload, rooms, exams, the seat generation algorithm, manual seat moves, exam-day check-in (including by student number for card scanning), attendance, and Socket.IO live updates with the Redis adapter.
- Added the instructor approval flow, per-student seating needs, and retries for serializable database transactions.
- Wrote the Playwright end-to-end tests and the CI workflows for pull requests.
- Built the continuous deployment pipeline to DigitalOcean Kubernetes, with registry cleanup and automatic rollback.
- Documented the autoscaling evidence, added a login load script, and removed the QR check-in codes in favour of card scanning and search.

### Ahmed Afifi: frontend and exam-day features

- Scaffolded the React and TypeScript frontend with Mantine, routing and role-protected pages.
- Added JWT login and sign-up end to end.
- Built the main UI flows in slices: instructor courses and roster upload, room seat maps, exam creation and seating generation, check-in and the student seat view, and real-time check-in updates with Socket.IO.
- Built the proctor experience: the exam selector and counts, a searchable student dropdown for check-in, barcode check-in, and the proctor map highlighting checked-in students.
- Added multi-room exams, roster editing with accessibility and left-handed needs, the seat map shared by students and instructors, and mobile-responsive headers.
- Resolved the large frontend and backend merge, including consolidating the database migrations into one initial migration.
- Most recently, added room double-booking prevention for exams, and made personal seating needs visible only to the student.

### Mohammed Abdulmunem: cloud infrastructure and deployment

- Created the DigitalOcean Kubernetes configuration:
  - the namespace;
  - the API Deployment and Service, with probes, resource requests and Secrets;
  - the Postgres StatefulSet with its PersistentVolumeClaim on DigitalOcean block storage;
  - Redis;
  - the Horizontal Pod Autoscaler;
  - the health-check CronJob.
- Containerized the web app (nginx image) and added its Kubernetes manifests.
- Set up public HTTPS: a Cilium Gateway with cert-manager and Let's Encrypt, plus plain-HTTP Services for deploying without a domain.
- Wrote most of the deployment runbook ([docs/deployment.md](docs/deployment.md)), covering monitoring, alerts and persistence testing.
- Built the k6 load test and its seed script for simulating check-in bursts.
- Assigned tasks for the proposal, and wrote [ai-session.md](ai-session.md).

**All members** reviewed pull requests, tested features across the stack, and contributed to the proposal, the presentation and this report.

## Lessons Learned and Concluding Remarks

**Agree on the interface early.** Our frontend and backend were first built on separate branches. By the time we merged them, they had drifted apart: the API had changed and the database migrations conflicted. We had to restore the backend, rebuild parts of the UI on top of it, and combine the migrations into one. Settling the API endpoints and data model together at the start, and merging smaller pieces more often, would have saved us a lot of time.

**Cloud requirements show up late.** Phone cameras only work over HTTPS. We learned this when card scanning failed on the live site, which forced us to add a domain, a Gateway and cert-manager late in the project. Testing on the real deployment early, not only locally, would have surfaced it sooner. We also hit smaller platform limits, such as the container registry's storage quota, which made our deploy pipeline fail until we added cleanup.

**Automated testing and deployment paid off.** Once every push to `main` was tested, deployed and smoke-tested automatically, with rollback on failure, we could change the app late in the project with confidence. The end-to-end tests caught several regressions, including during the frontend and backend merge.

**AI is useful but needs checking.** AI tools helped us explore designs and write code faster, but some suggestions didn't fit our requirements or the course material, and some generated code needed fixing. We learned to treat AI output as a draft to review and test, not a final answer.

### Concluding remarks

RollCall turned an exam-day logistics problem into a working cloud application: instructors set up seating from a roster and room layouts, and proctors check students in from their phones with live attendance across rooms. Building it gave us practical experience with containerization, Kubernetes orchestration, persistent storage, autoscaling, real-time communication across replicas, monitoring and CI/CD.

With more time, we would add email notifications when seats are assigned, automated database backups, more reliable card scanning, and integration with university systems such as Quercus.

## Video Demo

https://www.youtube.com/watch?v=DOsgoU3VghU

const bcrypt = require("bcryptjs");

const DEMO_PASSWORD = "dummy123";

const EMPLOYERS = [
  {
    name: "Aman Patel",
    email: "aman.patel@example.com",
    company_name: "Bharat Byteworks",
  },
  {
    name: "Lakshya Mehta",
    email: "lakshya.mehta@example.com",
    company_name: "NeemTree Biotech",
  },
  {
    name: "Meera Iyer",
    email: "meera.iyer@example.com",
    company_name: "Monsoon Data Labs",
  },
  {
    name: "Nikhil Rao",
    email: "nikhil.rao@example.com",
    company_name: "Deccan Engineering",
  },
  {
    name: "Saanvi Kapoor",
    email: "saanvi.kapoor@example.com",
    company_name: "Peepal Creative Studio",
  },
];

const JOB_SEEKERS = [
  { name: "Om Sharma", email: "om.sharma@example.com" },
  { name: "Advika Nair", email: "advika.nair@example.com" },
  { name: "Eshan Verma", email: "eshan.verma@example.com" },
  { name: "Priya Shah", email: "priya.shah@example.com" },
  { name: "Lakshmi Reddy", email: "lakshmi.reddy@example.com" },
  { name: "Zara Khan", email: "zara.khan@example.com" },
  { name: "Jay Malhotra", email: "jay.malhotra@example.com" },
  { name: "Ishita Desai", email: "ishita.desai@example.com" },
  { name: "Arjun Mehta", email: "arjun.mehta@example.com" },
  { name: "Gauri Kulkarni", email: "gauri.kulkarni@example.com" },
];

const DEMO_JOBS = [
  { title: "Frontend Developer", description: "Build accessible, responsive interfaces for our web products using React and TypeScript. Work closely with design and backend teams.", location: "Bengaluru, Karnataka", job_type: "full-time", salary_min: 900000, salary_max: 1500000 },
  { title: "Backend Developer", description: "Design and maintain Node.js APIs, improve database performance, and help deliver reliable services used by customers across India.", location: "Pune, Maharashtra", job_type: "full-time", salary_min: 1000000, salary_max: 1700000 },
  { title: "Full Stack Engineer", description: "Own features from database design through polished frontend delivery. Experience with JavaScript, SQL, and modern web frameworks is valued.", location: "Hyderabad, Telangana", job_type: "full-time", salary_min: 1200000, salary_max: 2000000 },
  { title: "Data Analyst", description: "Turn product and operations data into clear dashboards and recommendations. Strong SQL, spreadsheet, and communication skills are required.", location: "Mumbai, Maharashtra", job_type: "full-time", salary_min: 600000, salary_max: 1000000 },
  { title: "Data Scientist", description: "Develop and evaluate practical machine-learning models with our analytics team. You will work with structured datasets and communicate findings to product teams.", location: "Bengaluru, Karnataka", job_type: "full-time", salary_min: 1400000, salary_max: 2400000 },
  { title: "QA Automation Engineer", description: "Create and maintain automated test suites for web applications, investigate defects, and partner with engineers to improve release quality.", location: "Chennai, Tamil Nadu", job_type: "full-time", salary_min: 800000, salary_max: 1300000 },
  { title: "UI/UX Designer", description: "Research user needs and create clear flows, wireframes, and high-fidelity prototypes for mobile and web experiences.", location: "Remote", job_type: "full-time", work_mode: "remote", salary_min: 700000, salary_max: 1200000 },
  { title: "Product Manager", description: "Shape the roadmap for customer-facing products, define measurable outcomes, and coordinate delivery across design, engineering, and business teams.", location: "Bengaluru, Karnataka", job_type: "full-time", salary_min: 1600000, salary_max: 2600000 },
  { title: "DevOps Engineer", description: "Improve cloud infrastructure, observability, and deployment workflows while helping teams operate secure and dependable services.", location: "Gurugram, Haryana", job_type: "full-time", salary_min: 1200000, salary_max: 2000000 },
  { title: "Android Developer", description: "Build and maintain Android app features using Kotlin. Collaborate with product and design to deliver smooth experiences on a range of devices.", location: "Noida, Uttar Pradesh", job_type: "full-time", salary_min: 900000, salary_max: 1600000 },
  { title: "iOS Developer", description: "Develop native iOS features in Swift, write maintainable tests, and help improve the performance and accessibility of our mobile app.", location: "Mumbai, Maharashtra", job_type: "full-time", salary_min: 1000000, salary_max: 1800000 },
  { title: "Cybersecurity Analyst", description: "Support security reviews, triage reported issues, and help maintain clear security processes with engineering and IT teams.", location: "Pune, Maharashtra", job_type: "full-time", salary_min: 900000, salary_max: 1500000 },
  { title: "HR Generalist", description: "Support hiring coordination, onboarding, employee queries, and people operations for a growing team across multiple Indian cities.", location: "Jaipur, Rajasthan", job_type: "full-time", salary_min: 500000, salary_max: 850000 },
  { title: "Digital Marketing Specialist", description: "Plan and measure campaigns across search, social, and email. Use clear reporting to improve reach and qualified product interest.", location: "Ahmedabad, Gujarat", job_type: "full-time", salary_min: 550000, salary_max: 950000 },
  { title: "Customer Support Associate", description: "Help customers resolve product questions through email and chat, document recurring issues, and share feedback with the product team.", location: "Kochi, Kerala", job_type: "full-time", salary_min: 350000, salary_max: 550000 },
  { title: "Technical Writer", description: "Create and maintain user guides, setup instructions, and API documentation in collaboration with engineering and support.", location: "Remote", job_type: "contract", work_mode: "remote", salary_min: 600000, salary_max: 1000000 },
  { title: "Business Development Executive", description: "Build relationships with prospective business customers, understand their needs, and coordinate proposals with internal teams.", location: "Indore, Madhya Pradesh", job_type: "full-time", salary_min: 450000, salary_max: 800000 },
  { title: "Finance Associate", description: "Assist with monthly reconciliations, expense tracking, invoice processing, and preparation of clear financial reports.", location: "Delhi, Delhi", job_type: "full-time", salary_min: 500000, salary_max: 800000 },
  { title: "Operations Coordinator", description: "Coordinate schedules, vendor communication, and day-to-day processes while identifying practical ways to improve team operations.", location: "Surat, Gujarat", job_type: "full-time", salary_min: 400000, salary_max: 650000 },
  { title: "Software Engineering Intern", description: "Work with a mentor on scoped product features, code reviews, and automated tests. Suitable for students interested in web development.", location: "Bengaluru, Karnataka", job_type: "internship", salary_min: 240000, salary_max: 360000 },
];

async function seedDemoUsers(connection, { refresh = false } = {}) {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const accounts = [
    ...EMPLOYERS.map((user) => ({ ...user, role: "employer" })),
    ...JOB_SEEKERS.map((user) => ({
      ...user,
      role: "seeker",
      company_name: null,
    })),
  ];

  for (const user of accounts) {
    const onDuplicate = refresh
      ? `ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash),
           role = VALUES(role), company_name = VALUES(company_name), email_verified = 1`
      : 'ON DUPLICATE KEY UPDATE id = id'; // leave existing accounts exactly as they are
    await connection.query(
      `INSERT INTO users (name, email, password_hash, role, company_name, email_verified)
       VALUES (?, ?, ?, ?, ?, 1)
       ${onDuplicate}`,
      [user.name, user.email, passwordHash, user.role, user.company_name],
    );
  }
}

async function seedDemoJobs(connection, { refresh = false } = {}) {
  const employerIds = [];
  for (const employer of EMPLOYERS) {
    const [rows] = await connection.query(
      "SELECT id FROM users WHERE email = ? AND role = 'employer'",
      [employer.email],
    );
    if (!rows.length) throw new Error(`Demo employer ${employer.email} was not created.`);
    employerIds.push(rows[0].id);
  }

  const jobIds = [];

  for (let jobIndex = 0; jobIndex < DEMO_JOBS.length; jobIndex += 1) {
    const job = DEMO_JOBS[jobIndex];
    const employerId = employerIds[Math.floor(jobIndex * employerIds.length / DEMO_JOBS.length)];
    const [existing] = await connection.query(
      `SELECT id FROM jobs
       WHERE title = ? AND employer_id IN (${employerIds.map(() => "?").join(", ")})
       ORDER BY id LIMIT 1`,
      [job.title, ...employerIds],
    );
    const workMode = job.work_mode || 'onsite';
    if (existing.length) {
      if (refresh) {
        await connection.query(
          `UPDATE jobs
           SET employer_id = ?, description = ?, location = ?, job_type = ?, work_mode = ?, salary_min = ?, salary_max = ?
           WHERE id = ?`,
          [employerId, job.description, job.location, job.job_type, workMode, job.salary_min, job.salary_max, existing[0].id],
        );
      }
      jobIds.push(existing[0].id);
      continue;
    }

    const [result] = await connection.query(
      `INSERT INTO jobs (employer_id, company_name, title, description, location, job_type, work_mode, salary_min, salary_max)
       VALUES (?, (SELECT company_name FROM users WHERE id = ?), ?, ?, ?, ?, ?, ?, ?)`,
      [employerId, employerId, job.title, job.description, job.location, job.job_type, workMode, job.salary_min, job.salary_max],
    );
    jobIds.push(result.insertId);
  }

  return jobIds;
}

async function seedDemoApplications(connection, jobIds) {
  const seekerIds = [];
  for (const seeker of JOB_SEEKERS) {
    const [rows] = await connection.query(
      "SELECT id FROM users WHERE email = ? AND role = 'seeker'",
      [seeker.email],
    );
    if (!rows.length) throw new Error(`Demo job seeker ${seeker.email} was not created.`);
    seekerIds.push(rows[0].id);
  }

  const statuses = ["applied", "shortlisted", "rejected", "hired"];
  for (let jobIndex = 0; jobIndex < jobIds.length; jobIndex += 1) {
    for (const [applicationIndex, seekerOffset] of [0, 5].entries()) {
      const seekerIndex = (jobIndex + seekerOffset) % seekerIds.length;
      const [existing] = await connection.query(
        "SELECT id FROM applications WHERE job_id = ? AND seeker_id = ?",
        [jobIds[jobIndex], seekerIds[seekerIndex]],
      );
      if (existing.length) continue;

      const seeker = JOB_SEEKERS[seekerIndex];
      const job = DEMO_JOBS[jobIndex];
      await connection.query(
        `INSERT INTO applications (job_id, seeker_id, cover_letter, status)
         VALUES (?, ?, ?, ?)`,
        [
          jobIds[jobIndex],
          seekerIds[seekerIndex],
          `Hello, I am ${seeker.name}. I am interested in the ${job.title} role and would welcome the opportunity to discuss my experience.`,
          statuses[(jobIndex * 2 + applicationIndex) % statuses.length],
        ],
      );
    }
  }
}

module.exports = { seedDemoUsers, seedDemoJobs, seedDemoApplications };

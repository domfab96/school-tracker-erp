// Verifies a Staff ID + INDIVIDUAL PIN against Firestore (using the Firebase Admin
// SDK, which bypasses security rules) and, if valid, mints a real Firebase Auth
// custom token carrying the staff member's roles/school/department as custom
// claims.
//
// PIN model: each staff member has their own `pin` field on their staffAccounts
// doc (set by the Principal at account creation, resettable by the Principal —
// see teachers.js resetStaffPin()). There used to be one shared PIN per term for
// the whole school (schools/{schoolId}/settings/termPins) — that was a security
// risk (one leaked PIN compromised every staff member at once) and has been
// removed entirely; this function no longer reads that collection at all.
//
// Roles model: a staff member can hold MULTIPLE roles at once (e.g. Subject
// Teacher + Class Teacher + HOD), stored as `roles: string[]` on their
// staffAccounts doc (see teachers.js buildRolesArray()). `role` (singular) is
// still stamped as the first/primary role for any older code path that expects
// a single string, but `roles` is the source of truth — permissions.js unions
// capabilities across every role in the array.
//
// This exists because the client-side staff login used to read Firestore directly
// with no authenticated user at all — meaning `request.auth` was always null for
// every teacher/bursar/etc. session, so Firestore security rules had no way to
// tell who was asking. Routing staff login through this server-side function lets
// staff actually sign in via Firebase Auth, so rules can check
// request.auth.token.roles / .schoolId / .department like they do for
// Principal/LGA/State accounts.
//
// Setup required in Netlify (see README "Staff auth setup" section):
//   1. Firebase Console → Project Settings → Service Accounts → Generate new private key
//   2. In Netlify: Site settings → Environment variables → add FIREBASE_SERVICE_ACCOUNT_KEY
//      with the full contents of that downloaded JSON file (as one line/string).

const admin = require('firebase-admin');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)),
  });
}

const db = admin.firestore();

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  let staffId, pin;
  try {
    ({ staffId, pin } = JSON.parse(event.body || '{}'));
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
  }

  if (!staffId || !pin) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Staff ID and PIN are required' }) };
  }

  const cleanStaffId = String(staffId).trim().toUpperCase();
  const cleanPin = String(pin).trim();

  try {
    // Staff IDs encode the school code as the first segment (e.g. ETT-TCH-0001).
    // The lightweight /staffIdIndex/{staffId} doc maps a Staff ID to its schoolId
    // without needing to scan every school.
    const idxSnap = await db.collection('staffIdIndex').doc(cleanStaffId).get();
    if (!idxSnap.exists) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Staff ID not found. Check with your principal.' }) };
    }
    const { schoolId } = idxSnap.data();

    const staffSnap = await db.collection('schools').doc(schoolId)
      .collection('staffAccounts').doc(cleanStaffId).get();

    if (!staffSnap.exists || staffSnap.data().active === false) {
      return { statusCode: 401, body: JSON.stringify({ error: 'This Staff ID has been revoked. Contact your principal.' }) };
    }
    const staffData = staffSnap.data();

    if (!staffData.pin) {
      return { statusCode: 401, body: JSON.stringify({ error: 'No PIN set for this account yet. Ask your principal to set one.' }) };
    }
    if (String(staffData.pin).trim() !== cleanPin) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Incorrect PIN. Check with your principal.' }) };
    }

    // Synthetic, stable UID so the same staff member always maps to the same
    // Firebase Auth identity across logins/reloads.
    const uid = `staff_${schoolId}_${cleanStaffId}`;

    const roles = Array.isArray(staffData.roles) && staffData.roles.length
      ? staffData.roles
      : [staffData.role || 'teacher']; // fallback for any pre-multi-role accounts

    // subjectAssignments (Principal-built in the Create/Change Staff modals —
    // see js/teachers.js) is an array of {subject, classes:[...]} where each
    // `classes` entry may be a specific arm ("JSS 1A") or a bare level
    // ("JSS 1", meaning every arm of it). It's stamped as-is onto the token
    // for the CLIENT to do precise (subject, class) checks (see
    // canEditSubjectScores() in results.js). Firestore rules can't cheaply
    // iterate an array-of-maps to do that same pairing check, so we ALSO
    // stamp a flat, fully-expanded `assignedClasses` array (arms only, bare
    // levels expanded out) purely so firestore.rules can do a coarse but
    // real "is this student's class one the teacher is assigned to at all"
    // check with a simple hasAny() — see the /results write rule.
    let assignedClasses = [];
    const subjectAssignments = Array.isArray(staffData.subjectAssignments) ? staffData.subjectAssignments : [];
    if (subjectAssignments.length || staffData.classAssigned) {
      const ALL_LEVELS = ['Primary 1','Primary 2','Primary 3','Primary 4','Primary 5','Primary 6','JSS 1','JSS 2','JSS 3','SSS 1','SSS 2','SSS 3'];
      const armsMap = {};
      try {
        const armsSnap = await db.collection('schools').doc(schoolId).collection('classArms').get();
        armsSnap.forEach(d => { armsMap[d.id.replace(/_/g, ' ')] = d.data().arms || []; });
      } catch (e) { /* best-effort — falls back to treating every level as arm-less below */ }
      const expand = (c) => {
        if (ALL_LEVELS.includes(c)) {
          const arms = armsMap[c] || [];
          return arms.length ? arms : [c];
        }
        return [c];
      };
      const set = new Set();
      subjectAssignments.forEach(a => (a.classes || []).forEach(c => expand(c).forEach(x => set.add(x))));
      if (staffData.classAssigned) expand(staffData.classAssigned).forEach(x => set.add(x));
      assignedClasses = Array.from(set);
    }

    const claims = {
      role: roles[0],
      roles,
      schoolId,
      staffId: cleanStaffId,
      department: staffData.department || null,
      classAssigned: staffData.classAssigned || null,
      // Which specific subjects this staff member teaches at all, flattened
      // (no class info) — legacy field, still read by results.js as a
      // fallback for accounts not yet migrated to subjectAssignments. An
      // empty array means "not configured yet" and permissions.js/results.js
      // treat that as unrestricted rather than locking the teacher out of
      // everything.
      subjects: Array.isArray(staffData.subjects) ? staffData.subjects : [],
      subjectAssignments,
      assignedClasses,
      name: staffData.name || 'Staff',
    };

    let customToken;
    try {
      customToken = await admin.auth().createCustomToken(uid, claims);
    } catch (e) {
      // Firebase custom-token claims must serialize under 1000 bytes total —
      // js/teachers.js already warns the Principal before saving anything
      // this large, but an account saved before that guard existed could
      // still hit this. Fail with a clear, actionable message instead of a
      // raw 500.
      if (String(e.message || '').toLowerCase().includes('claims')) {
        return { statusCode: 500, body: JSON.stringify({ error: 'This account has too many subject/class assignments to sign in — ask your principal to split them across a second staff login.' }) };
      }
      throw e;
    }

    // Server-side write — bypasses Firestore rules entirely via the Admin SDK.
    db.collection('schools').doc(schoolId).collection('staffAccounts').doc(cleanStaffId)
      .update({ lastLogin: new Date().toISOString() }).catch(() => {});

    return {
      statusCode: 200,
      body: JSON.stringify({
        customToken,
        profile: {
          name: claims.name,
          role: claims.role,
          roles: claims.roles,
          schoolId,
          classAssigned: claims.classAssigned || '',
          department: claims.department,
          subjects: claims.subjects,
          subjectAssignments: claims.subjectAssignments,
          staffId: cleanStaffId,
          isStaffLogin: true,
        },
      }),
    };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server error: ' + e.message }) };
  }
};

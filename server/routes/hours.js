const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse');
const { getDb } = require('../database');
const { fetchReport, summaryCSV, detailCSV, entryList } = require('../utils/hoursReport');
const { fetchGroups, groupsCSV, GROUP_MODES, SORTS } = require('../utils/hoursGroups');
const { HOUR_TYPES } = require('../config/hourTypes');
const schoolYear = require('../utils/schoolYear');

const router = express.Router();

// Students may read the hours report, but only their own hours: an admin can
// ask for anyone (or one student via studentId), a student's own id always wins.
const reportScope = (req) => (req.user.type === 'admin'
  ? { studentId: req.query.studentId || '', includeFormer: req.query.includeFormer !== '0' && req.query.includeFormer !== 'false' }
  : { studentId: req.user.studentId, includeFormer: true });

const upload = multer({ storage: multer.memoryStorage() });

// Access: students sign in with only their student ID, so a student may only
// read and change their own hours. Everything else is for admins.
const isAdmin = (req) => req.user && req.user.type === 'admin';
const ownOrAdmin = (req, studentId) => isAdmin(req) || (req.user && String(req.user.studentId) === String(studentId));
const adminOnly = (req, res, next) => (isAdmin(req) ? next() : res.status(403).json({ error: 'Admin access required' }));
const forbidden = (res) => res.status(403).json({ error: 'You can only see and change your own hours' });
// Load an hour entry and check it belongs to the signed-in student (or admin)
const ownEntry = (req, res, next) => {
  getDb().get('SELECT student_id FROM hours WHERE id = ?', [req.params.id], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Entry not found' });
    if (!ownOrAdmin(req, row.student_id)) return forbidden(res);
    next();
  });
};

// Helper function to calculate hours between two times
const calculateHours = (timeIn, timeOut) => {
  const [inH, inM] = timeIn.split(':').map(Number);
  const [outH, outM] = timeOut.split(':').map(Number);
  return (outH + outM / 60) - (inH + inM / 60);
};

// Get stats for a specific student
router.get('/stats/:studentId', (req, res) => {
  const { studentId } = req.params;
  if (!ownOrAdmin(req, studentId)) return forbidden(res);
  const db = getDb();

  db.all(
    'SELECT * FROM hours WHERE student_id = ?',
    [studentId],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      const now = new Date();
      const startOfWeek = new Date(now);
      startOfWeek.setDate(now.getDate() - now.getDay());
      startOfWeek.setHours(0, 0, 0, 0);

      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      let totalHours = 0;
      let weekHours = 0;
      let monthHours = 0;
      let yearHours = 0;
      let yearEntries = 0;
      let totalEntries = rows.length;
      // Students see the current school year (Aug 1 - Jul 31) first
      const currentYear = schoolYear.currentLabel(now);

      rows.forEach(row => {
        const hours = calculateHours(row.time_in, row.time_out);
        totalHours += hours;
        if (schoolYear.labelForDate(row.date) === currentYear) {
          yearHours += hours;
          yearEntries += 1;
        }

        const entryDate = new Date(row.date);
        if (entryDate >= startOfWeek) {
          weekHours += hours;
        }
        if (entryDate >= startOfMonth) {
          monthHours += hours;
        }
      });

      res.json({
        totalHours: Math.round(totalHours * 100) / 100,
        weekHours: Math.round(weekHours * 100) / 100,
        monthHours: Math.round(monthHours * 100) / 100,
        totalEntries,
        schoolYear: currentYear,
        yearHours: Math.round(yearHours * 100) / 100,
        yearEntries
      });
    }
  );
});

// Get stats for all students (admin)
router.get('/stats', adminOnly, (req, res) => {
  const db = getDb();

  db.all(
    `SELECT hours.*, students.name
     FROM hours
     JOIN students ON hours.student_id = students.student_id
     WHERE students.is_former = 0`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      // Get all active students for complete list
      db.all('SELECT student_id, name FROM students WHERE is_former = 0 ORDER BY name', [], (err, students) => {
        if (err) {
          return res.status(500).json({ error: 'Database error' });
        }

        const now = new Date();
        const startOfWeek = new Date(now);
        startOfWeek.setDate(now.getDate() - now.getDay());
        startOfWeek.setHours(0, 0, 0, 0);

        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        // Build per-student stats
        const studentStats = {};
        students.forEach(s => {
          studentStats[s.student_id] = {
            studentId: s.student_id,
            name: s.name,
            totalHours: 0,
            weekHours: 0,
            monthHours: 0,
            entries: 0
          };
        });

        let classTotalHours = 0;
        let classWeekHours = 0;
        let classMonthHours = 0;

        rows.forEach(row => {
          const hours = calculateHours(row.time_in, row.time_out);
          const entryDate = new Date(row.date);

          if (studentStats[row.student_id]) {
            studentStats[row.student_id].totalHours += hours;
            studentStats[row.student_id].entries += 1;

            if (entryDate >= startOfWeek) {
              studentStats[row.student_id].weekHours += hours;
            }
            if (entryDate >= startOfMonth) {
              studentStats[row.student_id].monthHours += hours;
            }
          }

          classTotalHours += hours;
          if (entryDate >= startOfWeek) classWeekHours += hours;
          if (entryDate >= startOfMonth) classMonthHours += hours;
        });

        // Convert to array and round values
        const leaderboard = Object.values(studentStats)
          .map(s => ({
            ...s,
            totalHours: Math.round(s.totalHours * 100) / 100,
            weekHours: Math.round(s.weekHours * 100) / 100,
            monthHours: Math.round(s.monthHours * 100) / 100
          }))
          .sort((a, b) => b.totalHours - a.totalHours);

        res.json({
          classStats: {
            totalStudents: students.length,
            totalHours: Math.round(classTotalHours * 100) / 100,
            weekHours: Math.round(classWeekHours * 100) / 100,
            monthHours: Math.round(classMonthHours * 100) / 100,
            averageHours: students.length > 0
              ? Math.round((classTotalHours / students.length) * 100) / 100
              : 0
          },
          leaderboard
        });
      });
    }
  );
});

// GET /api/hours/report - Per-student hours report for certificates and forms
//
// The dashboard leaderboard shows only active students and has no year
// dimension, so past school years are invisible there. This is the way to pull
// one back out, with every field needed to print a certificate or fill a form.
//
// Query params:
//   year=2025-26    school year to report on, or "all"; omitted picks the year
//                   in progress, falling back to the newest year with hours
//   includeFormer=0 drop students marked former (default: they are included,
//                   since a past year's roster has usually graduated)
//   includeZero=1   list students with no hours in range (default: off)
//   hourType=       restrict to one category (poster_making, concessions, ...)
//   format=csv      per-student summary CSV; add detail=1 for one row per entry
//   entries=1       JSON only: also return the entries behind the totals
//
// Students get the same report scoped to themselves (see reportScope).
router.get('/report', async (req, res) => {
  const { year, hourType = '', format = 'json', detail } = req.query;
  const isOn = (value) => value === '1' || value === 'true';

  try {
    const { report, entries, availableYears } = await fetchReport({
      year,
      hourType,
      ...reportScope(req),
      includeZero: isOn(req.query.includeZero)
    });

    if (format === 'csv') {
      const wantsDetail = isOn(detail);
      const suffix = report.year === 'all' ? 'all-years' : report.year;
      const filename = `leadership-hours-${wantsDetail ? 'entries' : 'summary'}-${suffix}.csv`;
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(wantsDetail ? detailCSV(report, entries) : summaryCSV(report));
    }

    res.json({
      ...report,
      ...(isOn(req.query.entries) && { entries: entryList(report, entries) }),
      availableYears,
      hourTypes: HOUR_TYPES,
      groupModes: GROUP_MODES
    });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error('Hours report failed:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/hours/groups - Hours cut into certificate-sized blocks
//
// A year's hours on one certificate arrives long after the work. This splits a
// student's entries into the stretches worth recognizing on their own, so a
// certificate can go out while the activity is still fresh.
//
// Query params (year, includeFormer, hourType as /report, plus):
//   mode=run        how to cut the blocks: run (consecutive days of one
//                   activity), activity, type, month
//   maxGapDays=3    largest break a run tolerates before it becomes a second
//                   certificate; 3 keeps a Fri-Mon stretch together. run only
//   minHours=       drop blocks shorter than this many hours
//   minDays=        drop blocks covering fewer than this many days
//   studentId=      one student only
//   sort=recent     recent (most recently finished first), student, or hours
//   format=csv      one row per block, ready to mail-merge
//
// Students get only their own blocks (see reportScope).
router.get('/groups', adminOnly, async (req, res) => {
  const { year, hourType = '', mode, maxGapDays, minHours, minDays, sort, format = 'json' } = req.query;

  try {
    const result = await fetchGroups({
      year,
      hourType,
      mode,
      maxGapDays,
      minHours,
      minDays,
      sort,
      ...reportScope(req)
    });

    if (format === 'csv') {
      const suffix = result.year === 'all' ? 'all-years' : result.year;
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="leadership-hours-${result.mode}-${suffix}.csv"`);
      return res.send(groupsCSV(result));
    }

    res.json({ ...result, hourTypes: HOUR_TYPES, groupModes: GROUP_MODES, sorts: SORTS });
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error('Hours groups report failed:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// Get hours for a specific student
router.get('/student/:studentId', (req, res) => {
  const { studentId } = req.params;
  if (!ownOrAdmin(req, studentId)) return forbidden(res);
  const db = getDb();

  db.all(
    'SELECT * FROM hours WHERE student_id = ? ORDER BY date DESC, time_in DESC',
    [studentId],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(rows);
    }
  );
});

// Get all hours (for admin)
router.get('/all', adminOnly, (req, res) => {
  const db = getDb();

  db.all(
    `SELECT hours.*, students.name, students.is_former
     FROM hours
     JOIN students ON hours.student_id = students.student_id
     ORDER BY hours.date DESC, hours.time_in DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(rows);
    }
  );
});

// Log hours for a student
router.post('/', (req, res) => {
  const { studentId, date, timeIn, timeOut, item, hourType } = req.body;
  const db = getDb();
  if (studentId && !ownOrAdmin(req, studentId)) return forbidden(res);

  if (!studentId || !date || !timeIn || !timeOut) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  // Validate time_out is after time_in
  if (timeOut <= timeIn) {
    return res.status(400).json({ error: 'Time out must be after time in' });
  }

  // Check for duplicate entry
  db.get(
    'SELECT id FROM hours WHERE student_id = ? AND date = ? AND time_in = ? AND time_out = ?',
    [studentId, date, timeIn, timeOut],
    (err, existing) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (existing) {
        return res.status(400).json({ error: 'Duplicate entry: Hours for this date and time already exist' });
      }

      db.run(
        'INSERT INTO hours (student_id, date, time_in, time_out, item, hour_type) VALUES (?, ?, ?, ?, ?, ?)',
        [studentId, date, timeIn, timeOut, item || '', hourType || 'other'],
        function(err) {
          if (err) {
            return res.status(500).json({ error: 'Database error' });
          }
          res.json({ success: true, id: this.lastID });
        }
      );
    }
  );
});

// Update an hour entry
router.put('/:id', ownEntry, (req, res) => {
  const { id } = req.params;
  const { date, timeIn, timeOut, item, hourType } = req.body;
  const db = getDb();

  if (!date || !timeIn || !timeOut) {
    return res.status(400).json({ error: 'Date, time in, and time out are required' });
  }

  if (timeOut <= timeIn) {
    return res.status(400).json({ error: 'Time out must be after time in' });
  }

  db.run(
    'UPDATE hours SET date = ?, time_in = ?, time_out = ?, item = ?, hour_type = ? WHERE id = ?',
    [date, timeIn, timeOut, item || '', hourType || 'other', id],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (this.changes === 0) {
        return res.status(404).json({ error: 'Entry not found' });
      }

      res.json({ success: true });
    }
  );
});

// Delete an hour entry
router.delete('/:id', ownEntry, (req, res) => {
  const { id } = req.params;
  const db = getDb();

  db.run('DELETE FROM hours WHERE id = ?', [id], function(err) {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (this.changes === 0) {
      return res.status(404).json({ error: 'Entry not found' });
    }

    res.json({ success: true });
  });
});

// Helper to normalize time format
const normalizeTime = (timeStr) => {
  if (!timeStr) return null;

  // Already in HH:MM format
  if (/^\d{1,2}:\d{2}$/.test(timeStr)) {
    const [h, m] = timeStr.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }

  // Handle 12-hour format (e.g., "9:00 AM", "2:30 PM")
  const match = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?$/i);
  if (match) {
    let [, hours, minutes, period] = match;
    hours = parseInt(hours);

    if (period) {
      period = period.toUpperCase();
      if (period === 'PM' && hours !== 12) hours += 12;
      if (period === 'AM' && hours === 12) hours = 0;
    }

    return `${hours.toString().padStart(2, '0')}:${minutes}`;
  }

  return null;
};

// Helper to normalize date format
const normalizeDate = (date) => {
  if (!date) return null;

  let normalizedDate = date;
  if (date.includes('/')) {
    const parts = date.split('/');
    if (parts.length === 3) {
      const [month, day, year] = parts;
      normalizedDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) {
    return null;
  }

  return normalizedDate;
};

// Upload CSV of hours with smart duplicate handling
router.post('/upload-csv', adminOnly, upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const db = getDb();

  parse(req.file.buffer.toString(), {
    columns: true,
    skip_empty_lines: true,
    trim: true
  }, (err, records) => {
    if (err) {
      return res.status(400).json({ error: 'Failed to parse CSV file' });
    }

    if (records.length === 0) {
      return res.json({ success: true, added: 0, skipped: 0, conflicts: [], errors: [] });
    }

    // Get all valid student IDs and names
    db.all('SELECT student_id, name FROM students WHERE is_former = 0', [], (err, students) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      const studentMap = new Map(students.map(s => [s.student_id, s.name]));
      const results = [];
      const errors = [];
      const conflicts = [];
      let skipped = 0;
      let processed = 0;
      const total = records.length;

      const finishIfDone = () => {
        processed++;
        if (processed === total) {
          res.json({
            success: true,
            added: results.length,
            skipped,
            conflicts,
            errors
          });
        }
      };

      records.forEach((record, index) => {
        const rowNum = index + 2;

        // Support multiple column name formats
        const studentId = (record.student_id || record.studentId || record.StudentID || record['Student ID'] || '').toString();
        const date = record.date || record.Date || record.DATE;
        const timeIn = record.time_in || record.timeIn || record.TimeIn || record['Time In'] || record.start || record.Start;
        const timeOut = record.time_out || record.timeOut || record.TimeOut || record['Time Out'] || record.end || record.End;
        const item = record.item || record.Item || record.activity || record.Activity || record.description || '';

        // Validation
        if (!studentId) {
          errors.push(`Row ${rowNum}: Missing student ID`);
          finishIfDone();
          return;
        }

        if (!studentMap.has(studentId)) {
          errors.push(`Row ${rowNum}: Student ID "${studentId}" not found`);
          finishIfDone();
          return;
        }

        const normalizedDate = normalizeDate(date);
        if (!normalizedDate) {
          errors.push(`Row ${rowNum}: Invalid or missing date "${date}"`);
          finishIfDone();
          return;
        }

        if (!timeIn || !timeOut) {
          errors.push(`Row ${rowNum}: Missing time in or time out`);
          finishIfDone();
          return;
        }

        const normalizedTimeIn = normalizeTime(timeIn);
        const normalizedTimeOut = normalizeTime(timeOut);

        if (!normalizedTimeIn) {
          errors.push(`Row ${rowNum}: Invalid time in format "${timeIn}"`);
          finishIfDone();
          return;
        }

        if (!normalizedTimeOut) {
          errors.push(`Row ${rowNum}: Invalid time out format "${timeOut}"`);
          finishIfDone();
          return;
        }

        if (normalizedTimeOut <= normalizedTimeIn) {
          errors.push(`Row ${rowNum}: Time out must be after time in`);
          finishIfDone();
          return;
        }

        // Check for existing entry on same date for same student
        db.get(
          'SELECT id, time_in, time_out, item FROM hours WHERE student_id = ? AND date = ?',
          [studentId, normalizedDate],
          (err, existing) => {
            if (err) {
              errors.push(`Row ${rowNum}: Database error`);
              finishIfDone();
              return;
            }

            if (existing) {
              // Check if exact duplicate (same times)
              if (existing.time_in === normalizedTimeIn && existing.time_out === normalizedTimeOut) {
                // Exact duplicate - silently skip
                skipped++;
                finishIfDone();
                return;
              }

              // Different times - this is a conflict that needs resolution
              conflicts.push({
                rowNum,
                studentId,
                studentName: studentMap.get(studentId),
                date: normalizedDate,
                existing: {
                  id: existing.id,
                  timeIn: existing.time_in,
                  timeOut: existing.time_out,
                  item: existing.item || ''
                },
                new: {
                  timeIn: normalizedTimeIn,
                  timeOut: normalizedTimeOut,
                  item: item
                }
              });
              finishIfDone();
              return;
            }

            // No duplicate - insert the record
            db.run(
              'INSERT INTO hours (student_id, date, time_in, time_out, item) VALUES (?, ?, ?, ?, ?)',
              [studentId, normalizedDate, normalizedTimeIn, normalizedTimeOut, item],
              function(err) {
                if (err) {
                  errors.push(`Row ${rowNum}: Database error - ${err.message}`);
                } else {
                  results.push({ studentId, date: normalizedDate, timeIn: normalizedTimeIn, timeOut: normalizedTimeOut });
                }
                finishIfDone();
              }
            );
          }
        );
      });
    });
  });
});

// Resolve a conflict by choosing which entry to keep
router.post('/resolve-conflict', adminOnly, (req, res) => {
  const { existingId, action, newData } = req.body;
  // action: 'keep-existing', 'use-new', or 'keep-both'

  const db = getDb();

  if (action === 'keep-existing') {
    // Nothing to do, just acknowledge
    return res.json({ success: true, action: 'kept-existing' });
  }

  if (action === 'use-new') {
    // Update the existing entry with new times
    db.run(
      'UPDATE hours SET time_in = ?, time_out = ?, item = ? WHERE id = ?',
      [newData.timeIn, newData.timeOut, newData.item || '', existingId],
      function(err) {
        if (err) {
          return res.status(500).json({ error: 'Database error' });
        }
        res.json({ success: true, action: 'updated' });
      }
    );
    return;
  }

  if (action === 'keep-both') {
    // Insert the new entry alongside existing
    db.run(
      'INSERT INTO hours (student_id, date, time_in, time_out, item) VALUES (?, ?, ?, ?, ?)',
      [newData.studentId, newData.date, newData.timeIn, newData.timeOut, newData.item || ''],
      function(err) {
        if (err) {
          return res.status(500).json({ error: 'Database error' });
        }
        res.json({ success: true, action: 'added', id: this.lastID });
      }
    );
    return;
  }

  res.status(400).json({ error: 'Invalid action' });
});

module.exports = router;

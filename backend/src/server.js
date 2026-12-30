import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

import authRoutes from './routes/auth.js';
import configRoutes from './routes/config.js';
import branchRoutes from './routes/branches.js';
import patientFileRoutes from './routes/patientFiles.js';
import registrationRoutes from './routes/registration.js';
import clinicFlowRoutes from './routes/clinicFlow.js';
import vitalRoutes from './routes/vitals.js';
import courierRoutes from './routes/courier.js';
import masterDetailsRoutes from './routes/masterDetails.js';
import assessmentOptionRoutes from './routes/assessmentOptions.js';
import whatsappRoutes from './routes/whatsapp.js';
import { requireAuth } from './middleware/auth.js';
import { loadScope, ownRecordsOnly } from './middleware/scope.js';
import { query, h } from './db/query.js';

dotenv.config();

// The WhatsApp link-up (headless Chrome) can throw from its own timers, e.g. when the phone logs the
// device out. Log it and carry on: those errors must never take the whole clinic API down.
process.on('unhandledRejection', (e) => console.error('Unhandled rejection (kept running):', e?.message || e));
process.on('uncaughtException', (e) => console.error('Uncaught error (kept running):', e?.message || e));

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' })); // logo is stored as a data URL

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date() }));
app.use('/api/auth', authRoutes);

// Public: login page shows the clinic name and logo before sign-in.
app.get('/api/app-info', h(async (req, res) => {
  const [c] = await query('SELECT TOP 1 ClinicName, AppName, Logo FROM ClinicMaster ORDER BY ClinicId');
  res.json(c || { ClinicName: 'Care Multispeciality', AppName: 'CMHC' });
}));

app.use('/api', requireAuth, loadScope, ownRecordsOnly);
app.use('/api', configRoutes);
app.use('/api', branchRoutes);
app.use('/api', registrationRoutes);
app.use('/api', patientFileRoutes);
app.use('/api', clinicFlowRoutes);
app.use('/api', vitalRoutes);
app.use('/api', courierRoutes);
app.use('/api', masterDetailsRoutes);
app.use('/api', assessmentOptionRoutes);
app.use('/api', whatsappRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const PORT = Number(process.env.PORT) || 5000;
app.listen(PORT, () => console.log(`Care Multispeciality API on :${PORT}`));

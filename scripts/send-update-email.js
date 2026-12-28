/**
 * MUSE Music — Official Release Announcement Dispatcher
 *
 * Usage:
 *   node scripts/send-update-email.js --test           (Send test email only to dylengitaka@gmail.com)
 *   node scripts/send-update-email.js --to <email>     (Send test to specified email)
 *   node scripts/send-update-email.js --broadcast      (Send to all registered Firebase users)
 *   node scripts/send-update-email.js --preview        (Regenerate and display local preview path)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import nodemailer from 'nodemailer';
import { generateUpdateEmail } from './template.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function loadEnv() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env file not found in project root');
  }
  const env = {};
  fs.readFileSync(envPath, 'utf8').split('\n').forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const [key, ...values] = trimmed.split('=');
    if (key && values.length) {
      env[key.trim()] = values.join('=').trim().replace(/^["']|["']$/g, '');
    }
  });
  return env;
}

function getFirebaseUsers(forceRefresh = false) {
  const usersJsonPath = path.join(__dirname, 'firebase-users.json');

  if (forceRefresh || !fs.existsSync(usersJsonPath)) {
    console.log('[FIREBASE] Fetching registered users via Firebase CLI...');
    try {
      execSync('npx firebase auth:export scripts/firebase-users.json --project melo-bc6cc --format=json', {
        cwd: rootDir,
        stdio: 'inherit'
      });
    } catch (err) {
      console.warn('[FIREBASE] Warning: auth:export failed, falling back to local cache if available.');
    }
  }

  if (!fs.existsSync(usersJsonPath)) {
    throw new Error(`Users cache file not found at: ${usersJsonPath}`);
  }

  const raw = fs.readFileSync(usersJsonPath, 'utf8');
  const data = JSON.parse(raw);
  const users = data.users || [];
  return users.map(u => ({
    uid: u.localId,
    email: u.email,
    displayName: u.displayName || u.email.split('@')[0],
    createdAt: u.createdAt
  }));
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const args = process.argv.slice(2);
  const isBroadcast = args.includes('--broadcast');
  const isPreview = args.includes('--preview');
  const refreshUsers = args.includes('--refresh');
  const toArgIndex = args.indexOf('--to');
  const customTo = toArgIndex !== -1 && args[toArgIndex + 1] ? args[toArgIndex + 1] : null;

  const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const desktopPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'desktop/package.json'), 'utf8'));
  const androidVersion = rootPkg.version || '1.0.12';
  const desktopVersion = desktopPkg.version || '1.0.6';

  console.log('\n========================================');
  console.log('   MUSE MUSIC RELEASE DISPATCHER');
  console.log(`   Android v${androidVersion} | PC v${desktopVersion}`);
  console.log('========================================\n');

  if (isPreview) {
    execSync('node scripts/generate-preview.js', { cwd: rootDir, stdio: 'inherit' });
    console.log(`\n[PREVIEW] You can view the template locally at:\nfile:///${path.join(__dirname, 'preview-email.html').replace(/\\/g, '/')}\n`);
    return;
  }

  const env = loadEnv();
  if (!env.EMAIL_USER || !env.EMAIL_PASS) {
    throw new Error('EMAIL_USER or EMAIL_PASS missing in .env');
  }

  const users = getFirebaseUsers(refreshUsers);
  console.log(`[FIREBASE] Discovered ${users.length} registered accounts:`);
  users.forEach((u, i) => console.log(`   ${i + 1}. ${u.displayName} <${u.email}>`));

  let recipients = [];
  if (customTo) {
    const match = users.find(u => u.email.toLowerCase() === customTo.toLowerCase());
    recipients.push({
      email: customTo,
      displayName: match ? match.displayName : customTo.split('@')[0]
    });
    console.log(`\n[MODE] Custom Test Send -> ${customTo}`);
  } else if (isBroadcast) {
    recipients = users.filter(u => u.email && u.email.includes('@'));
    console.log(`\n[MODE] BROADCAST to ALL ${recipients.length} registered users`);
  } else {
    const targetEmail = 'dylengitaka@gmail.com';
    const match = users.find(u => u.email.toLowerCase() === targetEmail.toLowerCase());
    recipients.push({
      email: targetEmail,
      displayName: match ? match.displayName : 'Dylen'
    });
    console.log(`\n[MODE] Test Send -> ${targetEmail} (Dylen)`);
  }

  console.log(`[SMTP] Connecting to Gmail via ${env.EMAIL_USER}...`);
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: env.EMAIL_USER,
      pass: env.EMAIL_PASS
    }
  });

  await transporter.verify();
  console.log('[SMTP] Connection verified successfully.\n');

  // Hosted brand logo & subtle confetti background URLs directly in HTML (zero attachments)
  const rawBase = 'https://raw.githubusercontent.com/purimsq/MeloMusic/main';
  const logoUrl = `${rawBase}/public/icons/logo-badge-splash.png`;
  const confettiUrl = `${rawBase}/scripts/assets/muse-confetti.gif`;

  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < recipients.length; i++) {
    const user = recipients[i];
    const { html, text, subject } = generateUpdateEmail({
      name: user.displayName,
      androidVersion,
      desktopVersion,
      androidReleaseUrl: `https://github.com/purimsq/MeloMusic/releases/tag/android-v${androidVersion}`,
      androidDownloadUrl: `https://github.com/purimsq/MeloMusic/releases/download/android-v${androidVersion}/MUSE-Android-v${androidVersion}.apk`,
      desktopReleaseUrl: `https://github.com/purimsq/MeloMusic/releases/tag/v${desktopVersion}`,
      desktopDownloadUrl: `https://github.com/purimsq/MeloMusic/releases/download/v${desktopVersion}/MUSE-Setup-${desktopVersion}.exe`,
      allReleasesUrl: 'https://github.com/purimsq/MeloMusic/releases',
      logoSource: logoUrl,
      confettiSource: confettiUrl
    });

    const mailOptions = {
      from: `"MUSE Music" <${env.EMAIL_USER}>`,
      to: user.email,
      replyTo: `"MUSE Team" <${env.EMAIL_USER}>`,
      subject: subject,
      text: text,
      html: html
    };

    try {
      console.log(`[SENDING ${i + 1}/${recipients.length}] To: ${user.displayName} <${user.email}>...`);
      const info = await transporter.sendMail(mailOptions);
      console.log(`[SENT] Message ID: ${info.messageId}`);
      successCount++;
    } catch (err) {
      console.error(`[ERROR] Failed to send to ${user.email}:`, err.message);
      failCount++;
    }

    if (i < recipients.length - 1) {
      await sleep(1000);
    }
  }

  console.log('\n========================================');
  console.log(`   COMPLETE: ${successCount} sent, ${failCount} failed`);
  console.log('========================================\n');
}

main().catch(err => {
  console.error('[FATAL]', err);
  process.exit(1);
});

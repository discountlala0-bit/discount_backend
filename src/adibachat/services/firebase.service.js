import admin from 'firebase-admin';
import { getDecodedSecrets } from '../config/secrets.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';

const ADIBACHAT_FIREBASE_APP_NAME = 'adibachat';

let firebaseApp = null;

function initFirebase() {
  if (firebaseApp) return firebaseApp;

  const existing = admin.apps.find((a) => a?.name === ADIBACHAT_FIREBASE_APP_NAME);
  if (existing) {
    firebaseApp = existing;
    return firebaseApp;
  }

  try {
    let cert = null;
    if (process.env.ADIBACHAT_FIREBASE_SERVICE_ACCOUNT) {
      const raw = process.env.ADIBACHAT_FIREBASE_SERVICE_ACCOUNT.trim();
      const jsonStr = raw.startsWith('{')
        ? raw
        : Buffer.from(raw, 'base64').toString('utf8');
      cert = JSON.parse(jsonStr);
    } else if (
      process.env.ADIBACHAT_FIREBASE_PROJECT_ID &&
      process.env.ADIBACHAT_FIREBASE_CLIENT_EMAIL &&
      process.env.ADIBACHAT_FIREBASE_PRIVATE_KEY
    ) {
      cert = {
        project_id: process.env.ADIBACHAT_FIREBASE_PROJECT_ID,
        client_email: process.env.ADIBACHAT_FIREBASE_CLIENT_EMAIL,
        private_key: process.env.ADIBACHAT_FIREBASE_PRIVATE_KEY,
      };
    } else {
      const decoded = getDecodedSecrets();
      if (decoded?.firebaseServiceAccount) {
        cert = { ...decoded.firebaseServiceAccount };
      }
    }

    if (cert) {
      if (typeof cert.private_key === 'string') {
        cert.private_key = cert.private_key.replace(/\\n/g, '\n');
      }
      firebaseApp = admin.initializeApp(
        { credential: admin.credential.cert(cert) },
        ADIBACHAT_FIREBASE_APP_NAME,
      );
      console.log('[AdiBachat] Firebase Admin initialized successfully (isolated app)');
    } else {
      console.warn('[AdiBachat] Firebase Admin not configured (missing service account)');
    }
  } catch (err) {
    console.warn('[AdiBachat] Firebase Admin init failed:', err.message);
  }
  return firebaseApp;
}

initFirebase();

export function isFirebaseConfigured() {
  return Boolean(firebaseApp);
}

function serializeData(data = {}) {
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

export async function sendPushToTopic({
  topic = 'all',
  title,
  body,
  data = {},
}) {
  if (!firebaseApp) return null;
  try {
    return await admin.messaging(firebaseApp).send({
      topic,
      notification: { title, body },
      data: serializeData({ ...data, title, body }),
      android: {
        priority: 'high',
        notification: {
          channelId: 'adibachat_channel',
          icon: 'ic_notification',
          color: '#084387',
          sound: 'default',
        },
      },
      apns: { payload: { aps: { sound: 'default' } } },
    });
  } catch (err) {
    console.warn('FCM topic push failed:', err.message);
    return null;
  }
}

export async function sendUserPush({ userId, title, body, data = {} }) {
  if (!firebaseApp || !userId) return null;
  try {
    const user = await User.findById(userId).select('fcmTokens');
    const tokens = (user?.fcmTokens || []).filter(Boolean);
    if (!tokens.length) return null;

    const resp = await admin.messaging(firebaseApp).sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: serializeData({ ...data, title, body }),
      android: {
        priority: 'high',
        notification: {
          channelId: 'adibachat_channel',
          icon: 'ic_notification',
          color: '#084387',
          sound: 'default',
        },
      },
      apns: { payload: { aps: { sound: 'default' } } },
    });

    const stale = [];
    resp.responses.forEach((r, idx) => {
      const code = r.error?.code;
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        stale.push(tokens[idx]);
      }
    });
    if (stale.length) {
      await User.findByIdAndUpdate(userId, { $pull: { fcmTokens: { $in: stale } } });
    }
    return resp;
  } catch (err) {
    console.warn('FCM user push failed:', err.message);
    return null;
  }
}

/**
 * Creates a persistent in-app Notification document and fires an FCM push
 * notification (either directly to userId's devices or to the 'all' topic).
 */
export async function createAndPushNotification({
  userId = null,
  title,
  description,
  icon = 'tag',
  type = 'system',
  data = {},
}) {
  const notificationId = `NOTIF-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
  let notification = null;
  try {
    notification = await Notification.create({
      notificationId,
      user: userId || null,
      title,
      description,
      icon,
      type,
    });
  } catch (err) {
    console.warn(`[Notification] Save warning (${type}): ${err.message}`);
  }

  const payload = {
    notificationId,
    type,
    ...data,
  };

  if (userId) {
    void sendUserPush({ userId, title, body: description, data: payload });
  } else {
    void sendPushToTopic({ topic: 'all', title, body: description, data: payload });
  }

  return notification;
}

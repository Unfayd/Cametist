'use strict';

/**
 * Microsoft (cihaz kodu) girişi + Minecraft Services zinciri.
 * Çevrimdışı hesaplar için Java uyumlu UUID üretimi store.js içindedir.
 */
const { postJson, getJson } = require('./http');
const { sleep } = require('./http');

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate';
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize';
const MC_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox';
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile';

const SCOPE = 'XboxLive.signin offline_access';

const XERR = {
  2148916233: 'Bu Microsoft hesabında Xbox profili yok. Xbox.com adresinden bir profil oluşturun.',
  2148916235: 'Xbox Live bu ülkede/bölgede kullanılamıyor.',
  2148916236: 'Bu hesap için yetişkin doğrulaması gerekiyor.',
  2148916237: 'Bu hesap için yetişkin doğrulaması gerekiyor.',
  2148916238: 'Çocuk hesabı bir Microsoft ailesine eklenmeli.',
  2148916227: 'Bu hesap Xbox Live tarafından askıya alınmış.',
};

function friendlyError(err) {
  const body = err?.body;
  if (body && typeof body === 'object') {
    if (body.XErr && XERR[body.XErr]) return XERR[body.XErr];
    if (body.error === 'invalid_client') return 'Microsoft uygulama kimliği geçersiz. Ayarları kontrol edin.';
    if (body.error === 'unauthorized_client')
      return 'Uygulama kimliği cihaz kodu akışına izin vermiyor. Azure’da genel istemci akışlarını açın.';
    if (body.error_description) return String(body.error_description).split('\n')[0];
  }
  return err?.message || 'Bilinmeyen hata';
}

async function startDeviceCode(clientId) {
  if (!clientId) throw new Error('Microsoft uygulama kimliği ayarlanmamış.');
  const r = await postJson(DEVICE_CODE_URL, {
    client_id: clientId,
    scope: SCOPE,
  });
  return {
    deviceCode: r.device_code,
    userCode: r.user_code,
    verificationUri: r.verification_uri || 'https://microsoft.com/link',
    expiresIn: r.expires_in || 900,
    interval: r.interval || 5,
    message: r.message,
  };
}

/**
 * Cihaz kodu akışını tamamlar.
 * onPending(): her denemede çağrılır (arayüz durumu için)
 */
async function pollDeviceCode(clientId, deviceCode, { interval = 5, expiresIn = 900, onPending } = {}) {
  const deadline = Date.now() + expiresIn * 1000;
  let wait = Math.max(2, interval || 5);
  while (Date.now() < deadline) {
    await sleep(wait * 1000);
    if (onPending) onPending();
    try {
      const r = await postJson(TOKEN_URL, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: clientId,
        device_code: deviceCode,
      });
      return r;
    } catch (e) {
      const code = e?.body?.error;
      if (code === 'authorization_pending') continue;
      if (code === 'slow_down') {
        wait += 5;
        continue;
      }
      if (code === 'expired_token') throw new Error('Giriş kodunun süresi doldu. Yeniden deneyin.');
      if (code === 'authorization_declined') throw new Error('Giriş reddedildi.');
      throw new Error(friendlyError(e));
    }
  }
  throw new Error('Giriş zaman aşımına uğradı. Yeniden deneyin.');
}

async function xboxAuthenticate(msAccessToken) {
  return postJson(XBL_URL, {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${msAccessToken}`,
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  });
}

async function xstsAuthorize(xblToken) {
  return postJson(XSTS_URL, {
    Properties: {
      SandboxId: 'RETAIL',
      UserTokens: [xblToken],
    },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT',
  });
}

async function loginMinecraft(uhs, xstsToken) {
  return postJson(MC_LOGIN_URL, {
    identityToken: `XBL3.0 x=${uhs};${xstsToken}`,
  });
}

async function fetchProfile(accessToken) {
  return getJson(MC_PROFILE_URL, { Authorization: `Bearer ${accessToken}` });
}

/**
 * Microsoft jetonlarını Minecraft hesabına dönüştürür.
 */
async function completeLogin(tokenResponse, clientId) {
  const msAccess = tokenResponse.access_token;
  if (!msAccess) throw new Error('Microsoft erişim jetonu alınamadı.');

  const xbl = await xboxAuthenticate(msAccess).catch((e) => {
    throw new Error(`Xbox Live girişi başarısız: ${friendlyError(e)}`);
  });

  const xsts = await xstsAuthorize(xbl.Token).catch((e) => {
    throw new Error(`Xbox Live yetkilendirmesi başarısız: ${friendlyError(e)}`);
  });

  const uhs = xsts?.DisplayClaims?.xui?.[0]?.uhs;
  if (!uhs) throw new Error('Xbox kullanıcı kimliği alınamadı.');

  const mc = await loginMinecraft(uhs, xsts.Token).catch((e) => {
    throw new Error(`Minecraft oturumu açılamadı: ${friendlyError(e)}`);
  });

  const profile = await fetchProfile(mc.access_token).catch(async (e) => {
    if (e.status === 404) {
      throw new Error('Bu Microsoft hesabı Minecraft: Java Edition sahibi değil.');
    }
    throw new Error(`Minecraft profili alınamadı: ${friendlyError(e)}`);
  });

  const skin = profile.skins?.find((s) => s.state === 'ACTIVE') || profile.skins?.[0];

  return {
    type: 'microsoft',
    name: profile.name,
    uuid: profile.id,
    accessToken: mc.access_token,
    refreshToken: tokenResponse.refresh_token,
    expiresAt: Date.now() + (mc.expires_in || 86400) * 1000,
    xuid: uhs,
    clientId,
    skinUrl: skin?.url || null,
    capes: (profile.capes || []).map((c) => c.alias),
  };
}

async function refreshToken(clientId, refreshTokenValue) {
  const r = await postJson(TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshTokenValue,
    scope: SCOPE,
  });
  if (!r.access_token) throw new Error('Microsoft jetonu yenilenemedi.');
  return r;
}

/**
 * Süresi dolmuş Microsoft hesabını sessizce yeniler.
 * Dönüş: güncellenmiş hesap nesnesi (store'a yazılması çağırana aittir).
 */
async function refreshAccount(account, settings) {
  if (!account) throw new Error('Hesap seçilmedi.');
  if (account.type === 'offline') return account;
  const clientId = account.clientId || settings.msClientId;
  if (!clientId) throw new Error('Microsoft uygulama kimliği eksik.');
  const refreshValue = account.refreshToken || account.msRefreshToken;
  if (!refreshValue) throw new Error('Microsoft oturumu sona ermiş. Lütfen yeniden giriş yapın.');
  const tokens = await refreshToken(clientId, refreshValue).catch((e) => {
    throw new Error(`Microsoft oturumu yenilenemedi: ${friendlyError(e)}`);
  });
  const profile = await completeLogin(tokens, clientId);
  return { ...account, ...profile };
}

function isExpiring(account, marginMs = 10 * 60 * 1000) {
  if (!account || account.type !== 'microsoft') return false;
  return !account.expiresAt || account.expiresAt - Date.now() < marginMs;
}

module.exports = {
  startDeviceCode,
  pollDeviceCode,
  completeLogin,
  refreshAccount,
  refreshToken,
  isExpiring,
  friendlyError,
  SCOPE,
};

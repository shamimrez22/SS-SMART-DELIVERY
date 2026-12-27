import { auth, isVerifiedFirebaseAdmin } from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';

// Returns either a valid Express admin session token or a fresh short-lived Firebase ID token.
// Raw Firebase ID tokens are never persisted in localStorage/sessionStorage.
export async function getAdminAuthBearerToken(
  explicitToken?: string | null
): Promise<string | null> {
  if (explicitToken && explicitToken !== LOCAL_ADMIN_TOKEN) {
    return explicitToken;
  }
  try {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user && isVerifiedFirebaseAdmin(user)) {
      return await user.getIdToken();
    }
  } catch {
    // Offline or unauthenticated
  }
  return null;
}

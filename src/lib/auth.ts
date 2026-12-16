import { supabase, isSupabaseConfigured } from './supabase';
import { OrganizerAccount } from '../types';
import { passwordPolicyStatus, passwordSecurityMessage } from './passwordSecurity';

export interface AuthUserRole {
  userId: string;
  role: 'admin' | 'organizer' | 'voter';
}

/**
 * Sign in as an RSS Master Administrator using Supabase Auth.
 * Checks public.user_roles to ensure role = 'admin'.
 */
export async function signInAdmin(
  email: string,
  password: string
): Promise<{ success: boolean; message: string; userId?: string }> {
  if (!isSupabaseConfigured()) {
    return {
      success: false,
      message: 'Admin sign-in is unavailable because Supabase is not configured. Configure the production Supabase environment variables and try again.',
    };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) {
      return { success: false, message: error.message };
    }

    if (!data.user) {
      return { success: false, message: 'Authentication returned no user record.' };
    }

    // Verify role in public.user_roles
    const { data: roleRow, error: roleError } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', data.user.id)
      .maybeSingle();

    if (roleError && roleError.code !== 'PGRST116') {
      console.warn('Could not query user_roles table:', roleError);
    }

    if (roleError || roleRow?.role !== 'admin') {
      await supabase.auth.signOut();
      return {
        success: false,
        message: 'Access denied. Your account must have role = "admin" in public.user_roles.',
      };
    }

    return { success: true, message: 'Admin authenticated successfully', userId: data.user.id };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to authenticate admin.' };
  }
}

/**
 * Sign in as an Event Organizer using Supabase Auth.
 * Matches auth.uid() against public.organizers.id.
 */
export async function signInOrganizer(
  email: string,
  password: string
): Promise<{ success: boolean; message: string; organizer?: OrganizerAccount }> {
  if (!isSupabaseConfigured()) {
    return { success: false, message: 'Supabase credentials not configured in environment.' };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) {
      return { success: false, message: error.message };
    }

    if (!data.user) {
      return { success: false, message: 'No user account returned.' };
    }

    // Fetch organizer profile from public.organizers
    const { data: orgRow, error: orgError } = await supabase
      .from('organizers')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();

    if (orgError) {
      await supabase.auth.signOut();
      return { success: false, message: `Failed to load organizer profile: ${orgError.message}` };
    }

    if (!orgRow) {
      await supabase.auth.signOut();
      return {
        success: false,
        message: 'No organizer profile found matching your authenticated user ID.',
      };
    }

    if (orgRow.status !== 'approved') {
      await supabase.auth.signOut();
      return {
        success: false,
        message: orgRow.status === 'suspended'
          ? 'Your organizer account is suspended. Please contact Rooted Steeze Studios support.'
          : 'Your organizer account is pending administrator approval. You will be able to sign in after it is approved.',
      };
    }

    const organizer: OrganizerAccount = {
      id: orgRow.id,
      email: orgRow.email,
      organizationName: orgRow.organization_name,
      contactPhone: orgRow.contact_phone,
      momoNumber: orgRow.momo_number,
      momoNetwork: orgRow.momo_network,
      status: orgRow.status,
      profilePictureUrl: orgRow.profile_picture_url || undefined,
      bio: orgRow.bio || undefined,
      createdAt: orgRow.created_at,
    };

    return { success: true, message: 'Organizer authenticated successfully', organizer };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Authentication error occurred.' };
  }
}

/**
 * Register a new Event Organizer with Supabase Auth and public.organizers.
 */
export async function signUpOrganizer(params: {
  email: string;
  agreedToTerms: boolean;
}): Promise<{ success: boolean; message: string; organizer?: OrganizerAccount }> {
  if (!isSupabaseConfigured()) {
    return { success: false, message: 'Supabase credentials not configured in environment.' };
  }
  if (!params.agreedToTerms) {
    return { success: false, message: 'Please accept the Organizer Terms & Conditions before creating an account.' };
  }

  try {
    // The server endpoint is the authoritative leaked-password check.
    // Do not rely on a browser-side breach lookup to protect account creation.
    const cleanEmail = params.email.trim().toLowerCase();
    const { data, error } = await supabase.functions.invoke('secure-organizer-signup', {
      body: { email: cleanEmail, agreedToTerms: params.agreedToTerms },
    });

    if (error) {
      let detail: any = null;
      try {
        const context = (error as any).context;
        if (context && typeof context.clone === 'function') {
          detail = await context.clone().json();
        } else if (context && typeof context.json === 'function') {
          detail = await context.json();
        }
      } catch { /* use the SDK error message */ }
      return {
        success: false,
        message: detail?.error || error.message || 'Secure registration is temporarily unavailable. Please try again shortly.',
      };
    }
    if (!data?.success) {
      return { success: false, message: data?.error || 'Secure registration could not be completed.' };
    }

    // The controlled endpoint sends an invitation without accepting a password or organizer profile data.
    // The invite recipient sets the password and submits profile/payout details after email verification.
    return {
      success: true,
      message: typeof data.message === 'string'
        ? data.message
        : 'If registration can proceed, an invitation email will be sent. Open it to verify your email, set your password, and complete your organizer profile.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to complete organizer registration.' };
  }
}


/** Complete organizer registration only from a verified invite session. */
export async function completeOrganizerProfile(params: {
  password: string;
  organizationName: string;
  contactPhone: string;
  momoNumber: string;
  momoNetwork: 'MTN' | 'Telecel' | 'AT';
  agreedToTerms: boolean;
}): Promise<{ success: boolean; message: string }> {
  if (!isSupabaseConfigured()) return { success: false, message: 'Supabase credentials not configured in environment.' };
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const session = sessionData.session;
    if (sessionError || !session?.access_token) {
      return { success: false, message: 'Open the invitation link from your email first, then complete your profile.' };
    }
    const { data, error } = await supabase.functions.invoke('complete-organizer-profile', {
      body: {
        password: params.password,
        organizationName: params.organizationName.trim(),
        contactPhone: params.contactPhone.trim(),
        momoNumber: params.momoNumber.trim(),
        momoNetwork: params.momoNetwork,
        agreedToTerms: params.agreedToTerms,
      },
    });
    if (error) {
      let detail: any = null;
      try {
        const context = (error as any).context;
        if (context && typeof context.clone === 'function') detail = await context.clone().json();
        else if (context && typeof context.json === 'function') detail = await context.json();
      } catch { /* use SDK message */ }
      return { success: false, message: detail?.error || error.message || 'Could not complete organizer profile.' };
    }
    if (!data?.success) return { success: false, message: data?.error || 'Could not complete organizer profile.' };
    await supabase.auth.signOut();
    return { success: true, message: data.message || 'Profile submitted for administrator approval. You can sign in after approval.' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Could not complete organizer profile.' };
  }
}

/**
 * Sign out of current Supabase session.
 */
export async function signOutUser(): Promise<void> {
  if (isSupabaseConfigured()) {
    await supabase.auth.signOut();
  }
}

/**
 * Check if the active session corresponds to an admin or organizer.
 */
export async function checkCurrentSession(): Promise<{
  userId: string | null;
  isAdmin: boolean;
  organizer: OrganizerAccount | null;
}> {
  if (!isSupabaseConfigured()) {
    return { userId: null, isAdmin: false, organizer: null };
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData?.session?.user;

    if (!user) {
      return { userId: null, isAdmin: false, organizer: null };
    }

    // Check if admin in user_roles
    let isAdmin = false;
    const { data: roleRow } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (roleRow?.role === 'admin') {
      isAdmin = true;
    }

    // Check if organizer in organizers table
    let organizer: OrganizerAccount | null = null;
    const { data: orgRow } = await supabase
      .from('organizers')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (orgRow && orgRow.status === 'approved') {
      organizer = {
        id: orgRow.id,
        email: orgRow.email,
        organizationName: orgRow.organization_name,
        contactPhone: orgRow.contact_phone,
        momoNumber: orgRow.momo_number,
        momoNetwork: orgRow.momo_network,
        status: orgRow.status,
        profilePictureUrl: orgRow.profile_picture_url || undefined,
        bio: orgRow.bio || undefined,
        createdAt: orgRow.created_at,
      };
    }

    // Never restore an organizer session to a pending or suspended account.
    // An administrator may also have an organizer row, but that row does not grant organizer access.
    if (orgRow && orgRow.status !== 'approved' && !isAdmin) {
      await supabase.auth.signOut();
      return { userId: null, isAdmin: false, organizer: null };
    }

    return { userId: user.id, isAdmin, organizer };
  } catch (err) {
    console.warn('Failed to check session:', err);
    return { userId: null, isAdmin: false, organizer: null };
  }
}

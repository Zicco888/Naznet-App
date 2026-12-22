import emailjs from '@emailjs/browser';
import { pbDb as supabase } from './pocketbaseClient';

export const EMAILJS_CONFIG = {
  serviceId: 'service_6voiadd',
  templateId: 'template_l5ce2xw',
  publicKey: '35cxBEoLIzh5GeuKj',
};

// Initialize EmailJS with Public Key
emailjs.init("35cxBEoLIzh5GeuKj");
if (typeof window !== 'undefined' && (window as any).emailjs) {
  try {
    (window as any).emailjs.init("35cxBEoLIzh5GeuKj");
  } catch (initErr) {
    console.log("Global emailjs init note", initErr);
  }
}

/**
 * EXACT Real OTP function requested:
 * Generates 6-digit OTP, dispatches via service_6voiadd & template_l5ce2xw,
 * stores in localStorage ("naznet_otp", "naznet_otp_email"), and alerts user.
 */
export async function sendRealOTP(email: string): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  console.log("Sending OTP", otp, "to", cleanEmail);

  // Sync with Supabase users table for persistence
  try {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await supabase
      .from('users')
      .update({
        otp_code: otp,
        otp_expires_at: expiresAt,
      })
      .eq('email', cleanEmail);
  } catch (dbErr) {
    console.log("Supabase OTP sync note:", dbErr);
  }

  try {
    const client = (typeof window !== 'undefined' && (window as any).emailjs) || emailjs;
    const res = await client.send("service_6voiadd", "template_l5ce2xw", {
      email: cleanEmail,
      passcode: otp,
      time: "15 minutes"
    });
    console.log("EmailJS success", res);
    localStorage.setItem("naznet_otp", otp);
    localStorage.setItem("naznet_otp_email", cleanEmail);

    if (typeof window !== 'undefined' && window.alert) {
      try {
        window.alert("OTP sent to " + cleanEmail);
      } catch {
        // iframe environment fallback
      }
    }
    return otp;
  } catch (e: any) {
    console.error(e);
    if (typeof window !== 'undefined' && window.alert) {
      try {
        window.alert("Failed to send: " + (e?.text || e?.message || e));
      } catch {
        // iframe environment fallback
      }
    }
    throw e;
  }
}

export interface SendOtpResult {
  success: boolean;
  otp?: string;
  error?: string;
  message?: string;
}

/**
 * Standard wrapper that calls sendRealOTP
 */
export async function sendOTP(email: string): Promise<SendOtpResult> {
  try {
    const otp = await sendRealOTP(email);
    return {
      success: true,
      otp,
      message: `✅ OTP sent to ${email}`,
    };
  } catch (e: any) {
    return {
      success: false,
      error: `Failed to send: ${e?.text || e?.message || 'EmailJS error'}`,
    };
  }
}

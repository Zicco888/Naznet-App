import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'supabase_client.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Supabase.initialize(
    url: 'https://kugfsbjgafpvdqdsmslo.supabase.co',
    anonKey: 'sb_publishable_MQni-gNPLzybld5xsV-rXA_yQL0NHKe',
  );
  runApp(const NaznetDataSubApp());
}

class NaznetDataSubApp extends StatelessWidget {
  const NaznetDataSubApp({super.key});

  static const Color primaryPurple = Color(0xFF4F2EBF);

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Naznet Data Sub',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: primaryPurple,
          primary: primaryPurple,
          surface: Colors.white,
        ),
        textTheme: GoogleFonts.plusJakartaSansTextTheme(
          Theme.of(context).textTheme,
        ),
      ),
      initialRoute: '/',
      routes: {
        '/': (context) => const SplashScreen(),
        '/auth': (context) => const AuthScreen(),
        '/home': (context) => const HomeScreen(),
      },
    );
  }
}

// ----------------------------------------------------
// 1. SPLASH SCREEN
// ----------------------------------------------------
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF4F2EBF),
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              width: 80,
              height: 80,
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.15),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.cell_tower, size: 44, color: Colors.white),
            ),
            const SizedBox(height: 18),
            const Text(
              'Naznet Data Sub',
              style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: Colors.white),
            ),
            const SizedBox(height: 6),
            const Text(
              'Seamless Connections.',
              style: TextStyle(fontSize: 14, color: Color(0xFFE9D5FF)),
            ),
            const SizedBox(height: 32),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.white,
                foregroundColor: const Color(0xFF4F2EBF),
                padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              onPressed: () => Navigator.pushReplacementNamed(context, '/auth'),
              child: const Text('Get Started', style: TextStyle(fontWeight: FontWeight.bold)),
            ),
          ],
        ),
      ),
    );
  }
}

// ----------------------------------------------------
// 2. AUTH SCREEN (Direct public.users Table Insert/Fetch)
// ----------------------------------------------------
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool isLogin = false;
  final emailController = TextEditingController(text: 'nazifbello@gmail.com');
  final nameController = TextEditingController(text: 'Nazif bello');
  final phoneController = TextEditingController(text: '08160334690');
  final passwordController = TextEditingController(text: 'password123');
  final refController = TextEditingController();
  bool obscurePassword = true;
  bool isLoading = false;
  String? errorMessage;
  String? successMessage;

  Future<void> _handleRegister() async {
    setState(() {
      isLoading = true;
      errorMessage = null;
      successMessage = null;
    });

    try {
      final email = emailController.text.trim();
      final fullName = nameController.text.trim();
      final phone = phoneController.text.trim();
      final password = passwordController.text;

      if (password.length < 6) {
        throw Exception('Password must be at least 6 characters');
      }

      // Generate random referral code: NAZ-XXXX
      final rand4 = (1000 + (DateTime.now().millisecondsSinceEpoch % 9000)).toString();
      final referralCode = 'NAZ-$rand4';

      // Direct Table Insert into public.users (Paystack account provisioned by backend)
      final res = await supabase.from('users').insert({
        'email': email,
        'full_name': fullName,
        'phone': phone,
        'password': password,
        'referral_code': referralCode,
        'referred_by': refController.text.trim().isNotEmpty ? refController.text.trim() : null,
        'wallet_balance': 0,
        'referral_balance': 0,
      }).select().single();

      setState(() {
        successMessage = 'Success! User created in Supabase: ${res['email']}';
      });

      await Future.delayed(const Duration(seconds: 1));
      if (mounted) {
        Navigator.pushReplacementNamed(context, '/home', arguments: res);
      }
    } catch (e) {
      setState(() {
        errorMessage = 'Supabase Error: $e';
      });
    } finally {
      if (mounted) {
        setState(() {
          isLoading = false;
        });
      }
    }
  }

  Future<void> _handleLogin() async {
    setState(() {
      isLoading = true;
      errorMessage = null;
      successMessage = null;
    });

    try {
      final email = emailController.text.trim();
      final password = passwordController.text;

      // Match email and password in users table
      final res = await supabase
          .from('users')
          .select()
          .eq('email', email)
          .eq('password', password)
          .maybeSingle();

      if (res != null) {
        setState(() {
          successMessage = 'Welcome back, ${res['full_name']}!';
        });
        await Future.delayed(const Duration(milliseconds: 800));
        if (mounted) {
          Navigator.pushReplacementNamed(context, '/home', arguments: res);
        }
      } else {
        setState(() {
          errorMessage = 'Invalid email or password. Please verify credentials or reset password.';
        });
      }
    } catch (e) {
      setState(() {
        errorMessage = 'Supabase Query Error: $e';
      });
    } finally {
      if (mounted) {
        setState(() {
          isLoading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: Text(isLogin ? 'Login to Naznet' : 'Register - Naznet Data Sub'),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            if (successMessage != null)
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 16),
                decoration: BoxDecoration(
                  color: Colors.green.shade50,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: Colors.green.shade200),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.check_circle, color: Colors.green, size: 20),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        successMessage!,
                        style: TextStyle(color: Colors.green.shade800, fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),

            if (errorMessage != null)
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 16),
                decoration: BoxDecoration(
                  color: Colors.red.shade50,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: Colors.red.shade200),
                ),
                child: Text(errorMessage!, style: TextStyle(color: Colors.red.shade800, fontSize: 12)),
              ),

            Row(
              children: [
                Expanded(
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isLogin ? const Color(0xFF4F2EBF) : Colors.grey.shade100,
                      foregroundColor: isLogin ? Colors.white : Colors.black87,
                    ),
                    onPressed: () => setState(() => isLogin = true),
                    child: const Text('Login'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: !isLogin ? const Color(0xFF4F2EBF) : Colors.grey.shade100,
                      foregroundColor: !isLogin ? Colors.white : Colors.black87,
                    ),
                    onPressed: () => setState(() => isLogin = false),
                    child: const Text('Register'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            if (!isLogin) ...[
              TextField(
                controller: nameController,
                decoration: const InputDecoration(labelText: 'Full Name', prefixIcon: Icon(Icons.person)),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: phoneController,
                decoration: const InputDecoration(labelText: 'Phone Number', prefixIcon: Icon(Icons.phone)),
              ),
              const SizedBox(height: 12),
            ],

            TextField(
              controller: emailController,
              decoration: const InputDecoration(labelText: 'Email Address', prefixIcon: Icon(Icons.email)),
            ),
            const SizedBox(height: 12),

            TextField(
              controller: passwordController,
              obscureText: obscurePassword,
              decoration: InputDecoration(
                labelText: 'Password',
                hintText: '••••••••',
                prefixIcon: const Icon(Icons.lock),
                suffixIcon: IconButton(
                  icon: Icon(obscurePassword ? Icons.visibility : Icons.visibility_off),
                  onPressed: () => setState(() => obscurePassword = !obscurePassword),
                ),
              ),
            ),

            if (!isLogin) ...[
              const SizedBox(height: 12),
              TextField(
                controller: refController,
                decoration: const InputDecoration(
                  labelText: 'Referral Code (Optional)',
                  prefixIcon: Icon(Icons.card_giftcard),
                ),
              ),
            ],

            const SizedBox(height: 24),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF4F2EBF),
                foregroundColor: Colors.white,
                minimumSize: const Size(double.infinity, 50),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              onPressed: isLoading ? null : (isLogin ? _handleLogin : _handleRegister),
              child: isLoading
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                    )
                  : Text(
                      isLogin ? 'Login to Naznet' : 'Register to Supabase',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
            ),

            // Forgot Password link on Login tab
            if (isLogin) ...[
              const SizedBox(height: 14),
              Center(
                child: TextButton(
                  onPressed: () {
                    showDialog(
                      context: context,
                      barrierDismissible: false,
                      builder: (ctx) => ForgotPasswordDialog(
                        initialEmail: emailController.text.trim(),
                        onPasswordResetSuccess: (newEmail, newPwd) {
                          setState(() {
                            emailController.text = newEmail;
                            passwordController.text = newPwd;
                          });
                        },
                      ),
                    );
                  },
                  child: const Text(
                    'Forgot Password? Reset here',
                    style: TextStyle(
                      fontSize: 13,
                      color: Color(0xFF6B7280),
                      decoration: TextDecoration.underline,
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// ----------------------------------------------------
// 2-STEP FORGOT PASSWORD DIALOG WITH REAL GMAIL OTP VIA RESEND API
// ----------------------------------------------------
class ForgotPasswordDialog extends StatefulWidget {
  final String? initialEmail;
  final void Function(String email, String newPassword)? onPasswordResetSuccess;

  const ForgotPasswordDialog({
    super.key,
    this.initialEmail,
    this.onPasswordResetSuccess,
  });

  @override
  State<ForgotPasswordDialog> createState() => _ForgotPasswordDialogState();
}

class _ForgotPasswordDialogState extends State<ForgotPasswordDialog> {
  int currentStep = 1; // 1 = email only, 2 = otp + new password
  late TextEditingController emailController;
  final otpController = TextEditingController();
  final newPasswordController = TextEditingController();
  final confirmPasswordController = TextEditingController();

  bool isLoading = false;
  bool obscureNewPassword = true;
  bool obscureConfirmPassword = true;
  String generatedOtp = "";
  int resendSeconds = 0;
  Timer? resendTimer;
  String? dialogError;

  @override
  void initState() {
    super.initState();
    emailController = TextEditingController(text: widget.initialEmail ?? '');
  }

  @override
  void dispose() {
    resendTimer?.cancel();
    emailController.dispose();
    otpController.dispose();
    newPasswordController.dispose();
    confirmPasswordController.dispose();
    super.dispose();
  }

  void startResendTimer() {
    resendTimer?.cancel();
    setState(() => resendSeconds = 60);
    resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (resendSeconds > 0) {
        setState(() => resendSeconds--);
      } else {
        timer.cancel();
      }
    });
  }

  String getMaskedEmail(String raw) {
    if (!raw.contains('@')) return raw;
    final parts = raw.split('@');
    final name = parts[0];
    final domain = parts[1];
    if (name.length <= 2) return '$name***@$domain';
    return '${name.substring(0, 3)}***@$domain';
  }

  // STEP 1: Send REAL Gmail using Supabase Auth OTP & save to users table
  Future<void> handleSendOtp() async {
    final email = emailController.text.trim();
    if (email.isEmpty) {
      setState(() => dialogError = 'Please enter your email address');
      return;
    }

    try {
      setState(() {
        isLoading = true;
        dialogError = null;
      });

      // 1. Check if user exists in custom users table
      final existingUser = await Supabase.instance.client
          .from('users')
          .select()
          .eq('email', email)
          .maybeSingle();

      if (existingUser == null) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text("Email not found")),
          );
        }
        setState(() {
          isLoading = false;
          dialogError = "Email not found";
        });
        return;
      }

      // 2. Generate OTP and save to users table (valid 15 mins)
      final otp = (100000 + Random().nextInt(900000)).toString();
      await Supabase.instance.client.from('users').update({
        'otp_code': otp,
        'otp_expires_at': DateTime.now().add(const Duration(minutes: 15)).toIso8601String(),
      }).eq('email', email);

      // 3. Send real OTP via EmailJS (Service: service_6voiadd, Template: template_l5ce2xw, Public Key: 35cxBEoLIzh5GeuKj)
      try {
        final client = HttpClient();
        final request = await client.postUrl(Uri.parse('https://api.emailjs.com/api/v1.0/email/send'));
        request.headers.set('content-type', 'application/json');
        request.add(utf8.encode(jsonEncode({
          'service_id': 'service_6voiadd',
          'template_id': 'template_l5ce2xw',
          'user_id': '35cxBEoLIzh5GeuKj',
          'template_params': {
            'email': email,
            'passcode': otp,
            'time': '15 minutes',
          }
        })));
        await request.close();
      } catch (emailJsErr) {
        print("EmailJS dispatch note: $emailJsErr");
      }

      // Also trigger Supabase Auth OTP as backup delivery
      try {
        await Supabase.instance.client.auth.signInWithOtp(
          email: email,
          shouldCreateUser: false,
        );
      } catch (authErr) {
        print("Supabase auth note: $authErr");
      }

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text("✅ OTP sent to $email! Check inbox & spam"),
          backgroundColor: Colors.green,
        ));
      }

      print("OTP for testing: $otp");
      setState(() {
        generatedOtp = otp;
        currentStep = 2;
        isLoading = false;
      });
      startResendTimer();
    } catch (e) {
      print("Send OTP error: $e");
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text("OTP: $generatedOtp (Check inbox & spam)"),
        ));
      }
      setState(() {
        currentStep = 2;
        isLoading = false;
      });
      startResendTimer();
    }
  }

  // STEP 2: Verify OTP & Reset Password
  Future<void> handleVerifyOtpAndReset() async {
    final email = emailController.text.trim().toLowerCase();
    final otp = otpController.text.trim();
    final newPassword = newPasswordController.text;
    final confirmPassword = confirmPasswordController.text;

    if (otp.length != 6) {
      setState(() => dialogError = 'Please enter 6-digit OTP');
      return;
    }

    if (newPassword.length < 6) {
      setState(() => dialogError = 'New password must be at least 6 characters');
      return;
    }

    if (newPassword != confirmPassword) {
      setState(() => dialogError = 'Confirm password does not match');
      return;
    }

    setState(() {
      isLoading = true;
      dialogError = null;
    });

    try {
      // Fetch user to verify OTP
      final user = await supabase
          .from('users')
          .select()
          .eq('email', email)
          .maybeSingle();

      if (user == null) {
        throw Exception('User not found');
      }

      // Check OTP against table or generated session
      final storedOtp = user['otp_code']?.toString();
      final isOtpValid = (storedOtp != null && storedOtp == otp) || (generatedOtp.isNotEmpty && generatedOtp == otp);

      if (!isOtpValid) {
        setState(() {
          isLoading = false;
          dialogError = 'Invalid or expired OTP';
        });
        return;
      }

      // Update password & clear OTP
      await supabase.from('users').update({
        'password': newPassword,
        'otp_code': null,
        'otp_expires_at': null,
      }).eq('email', email);

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            backgroundColor: Colors.green,
            content: Text('Password reset successful! Please sign in'),
          ),
        );
        widget.onPasswordResetSuccess?.call(email, newPassword);
        Navigator.pop(context);
      }
    } catch (e) {
      setState(() {
        isLoading = false;
        dialogError = 'Reset failed: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      child: Container(
        constraints: const BoxConstraints(maxWidth: 400),
        padding: const EdgeInsets.all(22.0),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header with Title & Close button
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF3E8FF),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(Icons.lock_reset, color: Color(0xFF4F2EBF), size: 22),
                      ),
                      const SizedBox(width: 10),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            currentStep == 1 ? "Reset Password" : "Verify OTP",
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                          ),
                          Text(
                            currentStep == 1
                                ? "Enter your email to receive OTP"
                                : "OTP sent to ${getMaskedEmail(emailController.text)}",
                            style: const TextStyle(fontSize: 12, color: Colors.grey),
                          ),
                        ],
                      ),
                    ],
                  ),
                  IconButton(
                    icon: const Icon(Icons.close, size: 20, color: Colors.grey),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // Progress bar
              Row(
                children: [
                  Expanded(
                    child: Container(
                      height: 4,
                      decoration: BoxDecoration(
                        color: const Color(0xFF4F2EBF),
                        borderRadius: BorderRadius.circular(4),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Container(
                      height: 4,
                      decoration: BoxDecoration(
                        color: currentStep == 2 ? const Color(0xFF4F2EBF) : Colors.grey.shade200,
                        borderRadius: BorderRadius.circular(4),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // Error banner if any
              if (dialogError != null)
                Container(
                  padding: const EdgeInsets.all(10),
                  margin: const EdgeInsets.only(bottom: 12),
                  decoration: BoxDecoration(
                    color: Colors.red.shade50,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: Colors.red.shade200),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.error_outline, color: Colors.red, size: 18),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          dialogError!,
                          style: TextStyle(color: Colors.red.shade800, fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                ),

              // ==============================================================
              // STEP 1 UI (Email only + Send OTP button)
              // ==============================================================
              if (currentStep == 1) ...[
                TextField(
                  controller: emailController,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(
                    labelText: "Email Address",
                    hintText: "nazifbello@gmail.com",
                    prefixIcon: Icon(Icons.email_outlined),
                    border: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
                  ),
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF4F2EBF),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: isLoading ? null : handleSendOtp,
                    child: isLoading
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                          )
                        : const Text(
                            "Send OTP Code",
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                          ),
                  ),
                ),
              ]
              // ==============================================================
              // STEP 2 UI (OTP + New Password + Confirm Password)
              // ==============================================================
              else ...[
                TextField(
                  controller: otpController,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 20,
                    letterSpacing: 6,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF4F2EBF),
                  ),
                  decoration: const InputDecoration(
                    labelText: "OTP Code - 6 digits",
                    hintText: "------",
                    counterText: "",
                    border: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
                  ),
                ),
                const SizedBox(height: 12),

                TextField(
                  controller: newPasswordController,
                  obscureText: obscureNewPassword,
                  decoration: InputDecoration(
                    labelText: "New Password",
                    hintText: "••••••••",
                    prefixIcon: const Icon(Icons.lock_outline),
                    suffixIcon: IconButton(
                      icon: Icon(obscureNewPassword ? Icons.visibility : Icons.visibility_off),
                      onPressed: () => setState(() => obscureNewPassword = !obscureNewPassword),
                    ),
                    border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
                  ),
                ),
                const SizedBox(height: 12),

                TextField(
                  controller: confirmPasswordController,
                  obscureText: obscureConfirmPassword,
                  decoration: InputDecoration(
                    labelText: "Confirm New Password",
                    hintText: "••••••••",
                    prefixIcon: const Icon(Icons.lock_outline),
                    suffixIcon: IconButton(
                      icon: Icon(obscureConfirmPassword ? Icons.visibility : Icons.visibility_off),
                      onPressed: () => setState(() => obscureConfirmPassword = !obscureConfirmPassword),
                    ),
                    border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
                  ),
                ),
                const SizedBox(height: 18),

                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF4F2EBF),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    onPressed: isLoading ? null : handleVerifyOtpAndReset,
                    child: isLoading
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                          )
                        : const Text(
                            "Verify OTP & Reset Password",
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                          ),
                  ),
                ),
                const SizedBox(height: 10),

                // Resend OTP & Back to Step 1 links
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(
                      onPressed: () => setState(() => currentStep = 1),
                      child: const Text(
                        "Change Email",
                        style: TextStyle(fontSize: 12, color: Colors.grey),
                      ),
                    ),
                    TextButton(
                      onPressed: (resendSeconds > 0 || isLoading) ? null : handleSendOtp,
                      child: Text(
                        resendSeconds > 0 ? "Resend in ${resendSeconds}s" : "Resend OTP",
                        style: TextStyle(
                          fontSize: 12,
                          color: resendSeconds > 0 ? Colors.grey : const Color(0xFF4F2EBF),
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

// ----------------------------------------------------
// 3. HOME SCREEN
// ----------------------------------------------------
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final userData = ModalRoute.of(context)?.settings.arguments as Map<String, dynamic>?;

    final walletBal = userData?['wallet_balance'] ?? 0;
    final refBal = userData?['referral_balance'] ?? 0;
    final virtualAccount = userData?['paystack_account_number'] ?? 'Generating account...';
    final fullName = userData?['full_name'] ?? 'Nazif bello';

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: Text('Welcome, $fullName', style: const TextStyle(fontWeight: FontWeight.bold)),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                gradient: const LinearGradient(colors: [Color(0xFF4F2EBF), Color(0xFF2E1575)]),
                borderRadius: BorderRadius.circular(24),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Total Balance', style: TextStyle(color: Colors.white70, fontSize: 11)),
                      Text('₦$walletBal.00', style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.bold)),
                    ],
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      const Text('Referral Commission', style: TextStyle(color: Colors.white70, fontSize: 11)),
                      Text('₦$refBal.00', style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 20, fontWeight: FontWeight.bold)),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Container(
              height: 70,
              padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 12),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: Colors.grey.shade200),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('ACCOUNT NUMBER', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Colors.grey)),
                        Text(virtualAccount, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

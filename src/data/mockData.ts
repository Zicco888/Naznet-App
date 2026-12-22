import { DataPlan, NetworkType, Transaction, ReferralCommission } from '../types';

export const NETWORKS: { id: NetworkType; name: string; color: string; bg: string; border: string; logoColor: string }[] = [
  { id: 'MTN', name: 'MTN', color: '#000000', bg: '#FFCC00', border: '#EAB308', logoColor: '#FFCC00' },
  { id: 'Airtel', name: 'Airtel', color: '#FFFFFF', bg: '#ED1C24', border: '#DC2626', logoColor: '#ED1C24' },
  { id: 'Glo', name: 'Glo', color: '#FFFFFF', bg: '#23A849', border: '#16A34A', logoColor: '#23A849' },
  { id: '9mobile', name: '9mobile', color: '#FFFFFF', bg: '#006937', border: '#15803D', logoColor: '#006937' },
];

export const DATA_PLANS: Record<NetworkType, DataPlan[]> = {
  MTN: [
    { id: 'mtn-500mb', network: 'MTN', planType: 'SME', size: '500MB', price: 200, validity: '30 Days' },
    { id: 'mtn-1gb', network: 'MTN', planType: 'SME', size: '1GB', price: 330, validity: '30 Days' },
    { id: 'mtn-2gb', network: 'MTN', planType: 'SME', size: '2GB', price: 700, validity: '30 Days' },
    { id: 'mtn-5gb', network: 'MTN', planType: 'SME', size: '5GB', price: 1500, validity: '30 Days' },
    { id: 'mtn-10gb', network: 'MTN', planType: 'SME', size: '10GB', price: 2500, validity: '30 Days' },
    { id: 'mtn-20gb', network: 'MTN', planType: 'SME', size: '20GB', price: 4000, validity: '30 Days' },
    { id: 'mtn-40gb', network: 'MTN', planType: 'Corporate', size: '40GB', price: 8000, validity: '30 Days' },
  ],
  Airtel: [
    { id: 'air-500mb', network: 'Airtel', planType: 'SME', size: '500MB', price: 220, validity: '30 Days' },
    { id: 'air-1gb', network: 'Airtel', planType: 'SME', size: '1GB', price: 350, validity: '30 Days' },
    { id: 'air-2gb', network: 'Airtel', planType: 'SME', size: '2GB', price: 700, validity: '30 Days' },
    { id: 'air-5gb', network: 'Airtel', planType: 'SME', size: '5GB', price: 1500, validity: '30 Days' },
    { id: 'air-10gb', network: 'Airtel', planType: 'SME', size: '10GB', price: 2500, validity: '30 Days' },
    { id: 'air-20gb', network: 'Airtel', planType: 'SME', size: '20GB', price: 4200, validity: '30 Days' },
  ],
  Glo: [
    { id: 'glo-1gb', network: 'Glo', planType: 'Gifting', size: '1GB', price: 340, validity: '30 Days' },
    { id: 'glo-2gb', network: 'Glo', planType: 'Gifting', size: '2GB', price: 680, validity: '30 Days' },
    { id: 'glo-5gb', network: 'Glo', planType: 'Gifting', size: '5GB', price: 1450, validity: '30 Days' },
    { id: 'glo-10gb', network: 'Glo', planType: 'Gifting', size: '10GB', price: 2400, validity: '30 Days' },
    { id: 'glo-20gb', network: 'Glo', planType: 'Gifting', size: '20GB', price: 3900, validity: '30 Days' },
  ],
  '9mobile': [
    { id: '9mob-1gb', network: '9mobile', planType: 'SME', size: '1GB', price: 380, validity: '30 Days' },
    { id: '9mob-2gb', network: '9mobile', planType: 'SME', size: '2GB', price: 750, validity: '30 Days' },
    { id: '9mob-5gb', network: '9mobile', planType: 'SME', size: '5GB', price: 1600, validity: '30 Days' },
    { id: '9mob-10gb', network: '9mobile', planType: 'SME', size: '10GB', price: 2800, validity: '30 Days' },
  ],
};

export const ELECTRICITY_PROVIDERS = [
  { id: 'aedc', name: 'AEDC (Abuja)', states: 'FCT, Niger, Kogi, Nasarawa' },
  { id: 'kedco', name: 'KEDCO (Kano)', states: 'Kano, Katsina, Jigawa' },
  { id: 'jed', name: 'JED (Jos)', states: 'Plateau, Bauchi, Benue, Gombe' },
  { id: 'ekedc', name: 'EKEDC (Eko)', states: 'Lagos South' },
  { id: 'ikedc', name: 'IKEDC (Ikeja)', states: 'Lagos North' },
  { id: 'ibedc', name: 'IBEDC (Ibadan)', states: 'Oyo, Ogun, Osun, Kwara' },
  { id: 'kaedco', name: 'KAEDCO (Kaduna)', states: 'Kaduna, Sokoto, Kebbi, Zamfara' },
  { id: 'phed', name: 'PHED (Port Harcourt)', states: 'Rivers, Bayelsa, Cross River, Akwa Ibom' },
];

export const EXAM_PROVIDERS = [
  { id: 'jamb', name: 'JAMB PIN', fee: 3500, description: 'JAMB UTME/Direct Entry Registration e-PIN' },
  { id: 'waec', name: 'WAEC Scratch Card', fee: 4000, description: 'WAEC Result Checker e-PIN' },
  { id: 'neco', name: 'NECO Result Token', fee: 1500, description: 'NECO Official Online Result Token' },
  { id: 'nabteb', name: 'NABTEB PIN', fee: 1200, description: 'NABTEB Result Checker e-PIN' },
];

export const WATER_PROVIDERS = [
  { id: 'kaduna_water', name: 'Kaduna State Water Corporation', state: 'Kaduna' },
  { id: 'fct_water', name: 'FCT Water Board (Abuja)', state: 'Abuja' },
  { id: 'kano_water', name: 'Kano State Water Board', state: 'Kano' },
  { id: 'lagos_water', name: 'Lagos State Water Corporation', state: 'Lagos' },
];

// Initial transactions - Clean Slate (no mock transactions)
export const INITIAL_TRANSACTIONS: Transaction[] = [];

// Initial referral commissions (18 qualified = N900, 1 pending)
export const INITIAL_REFERRALS: ReferralCommission[] = [
  { id: 'ref-1', referrerId: 'user-ahmad', referredUserId: 'ref-u1', referredUser: 'Usman Bello', referredUserName: 'Usman Bello', referredUserPhone: '08034567890', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 18, 2024 • 09:12 AM', date: 'May 18, 2024', qualifiedAt: 'May 18, 2024 • 09:15 AM' },
  { id: 'ref-2', referrerId: 'user-ahmad', referredUserId: 'ref-u2', referredUser: 'Fatima Garba', referredUserName: 'Fatima Garba', referredUserPhone: '08023456781', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 17, 2024 • 02:20 PM', date: 'May 17, 2024', qualifiedAt: 'May 17, 2024 • 02:22 PM' },
  { id: 'ref-3', referrerId: 'user-ahmad', referredUserId: 'ref-u3', referredUser: 'Ibrahim Sani', referredUserName: 'Ibrahim Sani', referredUserPhone: '08101234567', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 17, 2024 • 11:05 AM', date: 'May 17, 2024', qualifiedAt: 'May 17, 2024 • 11:30 AM' },
  { id: 'ref-4', referrerId: 'user-ahmad', referredUserId: 'ref-u4', referredUser: 'Amina Aliyu', referredUserName: 'Amina Aliyu', referredUserPhone: '09012345678', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 16, 2024 • 04:45 PM', date: 'May 16, 2024', qualifiedAt: 'May 16, 2024 • 05:00 PM' },
  { id: 'ref-5', referrerId: 'user-ahmad', referredUserId: 'ref-u5', referredUser: 'Kabiru Adamu', referredUserName: 'Kabiru Adamu', referredUserPhone: '07034567891', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 16, 2024 • 08:30 AM', date: 'May 16, 2024', qualifiedAt: 'May 16, 2024 • 08:45 AM' },
  { id: 'ref-6', referrerId: 'user-ahmad', referredUserId: 'ref-u6', referredUser: 'Zainab Mohammed', referredUserName: 'Zainab Mohammed', referredUserPhone: '08123456782', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 15, 2024 • 07:10 PM', date: 'May 15, 2024', qualifiedAt: 'May 15, 2024 • 07:20 PM' },
  { id: 'ref-7', referrerId: 'user-ahmad', referredUserId: 'ref-u7', referredUser: 'Balarabe Umar', referredUserName: 'Balarabe Umar', referredUserPhone: '08098765432', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 15, 2024 • 01:00 PM', date: 'May 15, 2024', qualifiedAt: 'May 15, 2024 • 01:10 PM' },
  { id: 'ref-8', referrerId: 'user-ahmad', referredUserId: 'ref-u8', referredUser: 'Halima Danjuma', referredUserName: 'Halima Danjuma', referredUserPhone: '08145678901', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 14, 2024 • 10:25 AM', date: 'May 14, 2024', qualifiedAt: 'May 14, 2024 • 10:40 AM' },
  { id: 'ref-9', referrerId: 'user-ahmad', referredUserId: 'ref-u9', referredUser: 'Musa Abdullahi', referredUserName: 'Musa Abdullahi', referredUserPhone: '09087654321', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 14, 2024 • 07:15 AM', date: 'May 14, 2024', qualifiedAt: 'May 14, 2024 • 07:25 AM' },
  { id: 'ref-10', referrerId: 'user-ahmad', referredUserId: 'ref-u10', referredUser: 'Maryam Idris', referredUserName: 'Maryam Idris', referredUserPhone: '07012345678', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 13, 2024 • 09:00 PM', date: 'May 13, 2024', qualifiedAt: 'May 13, 2024 • 09:15 PM' },
  { id: 'ref-11', referrerId: 'user-ahmad', referredUserId: 'ref-u11', referredUser: 'Suleiman Yahaya', referredUserName: 'Suleiman Yahaya', referredUserPhone: '08187654321', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 13, 2024 • 03:40 PM', date: 'May 13, 2024', qualifiedAt: 'May 13, 2024 • 04:00 PM' },
  { id: 'ref-12', referrerId: 'user-ahmad', referredUserId: 'ref-u12', referredUser: 'Khadija Lawal', referredUserName: 'Khadija Lawal', referredUserPhone: '08076543210', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 12, 2024 • 06:20 PM', date: 'May 12, 2024', qualifiedAt: 'May 12, 2024 • 06:35 PM' },
  { id: 'ref-13', referrerId: 'user-ahmad', referredUserId: 'ref-u13', referredUser: 'Aliyu Haruna', referredUserName: 'Aliyu Haruna', referredUserPhone: '08134567892', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 12, 2024 • 11:10 AM', date: 'May 12, 2024', qualifiedAt: 'May 12, 2024 • 11:20 AM' },
  { id: 'ref-14', referrerId: 'user-ahmad', referredUserId: 'ref-u14', referredUser: 'Saadatu Shehu', referredUserName: 'Saadatu Shehu', referredUserPhone: '09023456789', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 11, 2024 • 02:05 PM', date: 'May 11, 2024', qualifiedAt: 'May 11, 2024 • 02:30 PM' },
  { id: 'ref-15', referrerId: 'user-ahmad', referredUserId: 'ref-u15', referredUser: 'Mansur Jibril', referredUserName: 'Mansur Jibril', referredUserPhone: '07089012345', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 11, 2024 • 09:50 AM', date: 'May 11, 2024', qualifiedAt: 'May 11, 2024 • 10:00 AM' },
  { id: 'ref-16', referrerId: 'user-ahmad', referredUserId: 'ref-u16', referredUser: 'Rabiou Hassan', referredUserName: 'Rabiou Hassan', referredUserPhone: '08167890123', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 10, 2024 • 05:30 PM', date: 'May 10, 2024', qualifiedAt: 'May 10, 2024 • 05:45 PM' },
  { id: 'ref-17', referrerId: 'user-ahmad', referredUserId: 'ref-u17', referredUser: 'Shuaibu Salisu', referredUserName: 'Shuaibu Salisu', referredUserPhone: '08065432109', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 10, 2024 • 12:15 PM', date: 'May 10, 2024', qualifiedAt: 'May 10, 2024 • 12:30 PM' },
  { id: 'ref-18', referrerId: 'user-ahmad', referredUserId: 'ref-u18', referredUser: 'Bashir Nuhu', referredUserName: 'Bashir Nuhu', referredUserPhone: '08154321098', isQualified: true, commissionAmount: 50, earning: 50, status: 'qualified', createdAt: 'May 09, 2024 • 10:15 AM', date: 'May 09, 2024', qualifiedAt: 'May 09, 2024 • 10:20 AM' },
  // 1 Pending referral (new friend who registered with referral code, awaiting first buy)
  { id: 'ref-19', referrerId: 'user-ahmad', referredUserId: 'ref-u19', referredUser: 'Amina Danladi', referredUserName: 'Amina Danladi', referredUserPhone: '08091122334', isQualified: false, commissionAmount: 50, earning: 0, status: 'pending', createdAt: 'Today • 10:15 AM', date: 'Today' },
];

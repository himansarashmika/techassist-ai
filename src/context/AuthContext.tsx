import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isTechnician: boolean;
  isAdmin: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  updateProfileDetails: (displayName: string, organization: string) => Promise<void>;
  authError: string | null;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const ADMIN_EMAIL = 'zoomclasszc@gmail.com';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isTechRecord, setIsTechRecord] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthError(null);

      if (!firebaseUser) {
        setProfile(null);
        setIsTechRecord(false);
        setAuthReady(true);
        return;
      }

      try {
        const isOwnerAdmin =
          firebaseUser.email?.toLowerCase() === ADMIN_EMAIL &&
          firebaseUser.emailVerified;

        const userRef = doc(db, 'users', firebaseUser.uid);
        let userSnap;
        try {
          userSnap = await getDoc(userRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
        }

        if (!userSnap.exists()) {
          const newProfile = {
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
            email: firebaseUser.email || 'user@example.com',
            organization: '',
            role: isOwnerAdmin ? 'admin' : 'customer',
            availability: isOwnerAdmin ? 'available' : 'offline',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(userRef, newProfile);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `users/${firebaseUser.uid}`);
          }
          const createdSnap = await getDoc(userRef);
          setProfile(createdSnap.data() as UserProfile);
        } else {
          setProfile(userSnap.data() as UserProfile);
        }

        const techRef = doc(db, 'technicians', firebaseUser.uid);
        try {
          const techSnap = await getDoc(techRef);
          if (techSnap.exists()) {
            setIsTechRecord(true);
          } else if (isOwnerAdmin) {
            await setDoc(techRef, {
              uid: firebaseUser.uid,
              displayName: firebaseUser.displayName || 'Lead Support Technician',
              specialty: 'General Technical Support',
              availability: 'available',
              activeTicketsCount: 0,
              updatedAt: serverTimestamp(),
            });
            setIsTechRecord(true);
          } else {
            setIsTechRecord(false);
          }
        } catch {
          setIsTechRecord(isOwnerAdmin);
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Authentication initialization error');
      } finally {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setAuthError(msg);
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  const updateProfileDetails = async (displayName: string, organization: string) => {
    if (!user) return;
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: displayName.trim().slice(0, 120),
        organization: organization.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName: displayName.trim(),
              organization: organization.trim(),
            }
          : prev
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const isAdmin =
    Boolean(user?.email?.toLowerCase() === ADMIN_EMAIL && user?.emailVerified) ||
    profile?.role === 'admin';

  const isTechnician = isAdmin || isTechRecord || profile?.role === 'technician';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        isTechnician,
        isAdmin,
        signInWithGoogle,
        signOut,
        updateProfileDetails,
        authError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

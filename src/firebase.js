import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBdY2Sl7QzHoUHJ3li-m5QTxCnP0Y_J8UE",
  authDomain: "team-planner-48251.firebaseapp.com",
  projectId: "team-planner-48251",
  storageBucket: "team-planner-48251.firebasestorage.app",
  messagingSenderId: "566300292408",
  appId: "1:566300292408:web:45782224ce67c8cb6dfdcd"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
"use client";

import { io } from "socket.io-client";

export const socket = io("https://rulshop.tech", {
  autoConnect: true,
  transports: ["websocket"],
  withCredentials: true,
  auth: {
    serverOffset: 0,
  },
});

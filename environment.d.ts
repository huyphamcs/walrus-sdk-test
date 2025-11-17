// environment.d.ts
declare global {
  namespace NodeJS {
    interface ProcessEnv {
      PRIVATE_KEY:string
      // Add other environment variables here
    }
  }
}

export {}; // Important to make this a module
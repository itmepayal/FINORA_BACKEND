import type { Config } from 'jest';

const config: Config = {
    preset: 'ts-jest',
    testEnvironment: 'node',
    roots: ['<rootDir>/tests'],
    testMatch: ['**/*.test.ts'],
    moduleFileExtensions: ['ts', 'js', 'json'],
    transform: {
        '^.+\\.[tj]sx?$': [
            'ts-jest',
            {
                tsconfig: {
                    allowJs: true,
                },
            },
        ],
    },
    transformIgnorePatterns: ['node_modules/(?!(jose|jwks-rsa)/)'],
    clearMocks: true,
    verbose: true,
};

export default config;

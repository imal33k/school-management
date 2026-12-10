pipeline {
    agent any

    tools {
        nodejs 'Node24'
    }

    environment {
        APP_NAME = 'school-management'
        NODE_ENV = 'test'
        IMAGE_NAME = 'school-management-backend'
        CONTAINER_NAME = 'school-management-api'
    }

    stages {
        stage('Checkout') {
            steps {
                git branch: 'main',
                    url: 'https://github.com/imal33k/school-management.git'
            }
        }

        stage('Install Dependencies') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Generate Prisma Client') {
            steps {
                sh '''
                    DATABASE_URL="postgresql://build:build@localhost:5432/build" npx prisma generate
                '''
            }
        }

        stage('Test') {
            steps {
                sh 'npm run test'
            }
        }

        stage('Build Application') {
            steps {
                sh '''
                    DATABASE_URL="postgresql://build:build@localhost:5432/build" npm run build
                '''
            }
        }

        stage('Building Our Image') {
            steps {
                sh '''
                    docker build \
                      -t ${IMAGE_NAME}:${BUILD_NUMBER} \
                      -t ${IMAGE_NAME}:latest .
                '''
            }
        }

        stage('Deploy Application') {
    steps {
        echo 'Deploying the new Docker image...'

        withCredentials([
            string(
                credentialsId: 'schoolhouse-database-url',
                variable: 'DATABASE_URL'
            )
        ]) {
            sh '''
                DB_URL=$(printf '%s' "$DATABASE_URL" | sed -E 's/@(localhost|127\\.0\\.0\\.1):/@host.docker.internal:/')

                docker rm -f ${CONTAINER_NAME} || true

                docker run -d \
                  --name ${CONTAINER_NAME} \
                  --restart unless-stopped \
                  -p 3000:3000 \
                  -e NODE_ENV=production \
                  -e DATABASE_URL="$DB_URL" \
                  ${IMAGE_NAME}:${BUILD_NUMBER}
            '''
        }
    }
}

        stage('Verify Deployment') {
    steps {
        sh '''
            sleep 5

            for i in $(seq 1 12); do
                if node -e "fetch('http://localhost:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
                    echo "Application is healthy!"
                    exit 0
                fi

                echo "Waiting for application to start... ($i/12)"
                sleep 5
            done

            echo "Deployment health check failed!"
            docker logs ${CONTAINER_NAME}
            exit 1
        '''
    }
}
    }
}

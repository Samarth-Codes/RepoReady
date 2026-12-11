from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.config import settings

url = make_url(str(settings.database_url)).set(drivername="postgresql+psycopg")
engine = create_engine(
    url,
    pool_size=settings.pool_size,
    max_overflow=settings.pool_overflow,
    pool_recycle=900,
    hide_parameters=True,
    pool_pre_ping=True,
    pool_timeout=3,
    connect_args={"connect_timeout": 3},
)
Session = sessionmaker(engine, expire_on_commit=False)
